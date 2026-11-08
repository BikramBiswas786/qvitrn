/**
 * Bridge/light-client PQ attestation desk demo.
 * Fetches Sepolia finalized + BTC testnet tip, threshold-ML-DSA-65 signs, anchors on HCS.
 * Label: tested (desk-held test key).
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import {
  AccountId, Client, Hbar, PrivateKey, TopicMessageSubmitTransaction,
} from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOPIC = "0.0.11345042";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(root, "scripts/bin/qvitrn-threshold-mldsa-go");
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!existsSync(bin)) { console.error("missing Go threshold CLI"); process.exit(1); }
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) { console.error("HEDERA_OPERATOR_KEY required"); process.exit(1); }

const sha384Text = (v) => createHash("sha384").update(v, "utf8").digest("hex");
const out = { label: "tested (desk-held test key)", attestations: [] };

async function fetchSepolia() {
  const rpc = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
  const res = await fetch(rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBlockByNumber", params: ["finalized", false] }),
  });
  const body = await res.json();
  if (!body.result?.hash) throw new Error("sepolia fetch failed: " + JSON.stringify(body).slice(0, 200));
  return {
    chain: "ethereum-sepolia",
    height: parseInt(body.result.number, 16),
    blockHash: body.result.hash.replace(/^0x/, "").toLowerCase(),
    observedAt: new Date().toISOString(),
    source: rpc,
  };
}

async function fetchBtcTestnet() {
  const base = process.env.BTC_TESTNET_API || "https://blockstream.info/testnet/api";
  const tipHash = (await (await fetch(`${base}/blocks/tip/hash`)).text()).trim().toLowerCase();
  const block = await (await fetch(`${base}/block/${tipHash}`)).json();
  return {
    chain: "bitcoin-testnet",
    height: Number(block.height),
    blockHash: String(block.id || tipHash).toLowerCase(),
    observedAt: new Date().toISOString(),
    source: base,
  };
}

function canonical(p) {
  return [
    "q-vitrn/bridge-attest@1",
    `chain=${p.chain}`,
    `height=${p.height}`,
    `blockHash=${p.blockHash}`,
    `observedAt=${p.observedAt}`,
    `source=${p.source}`,
  ].join("\n");
}

const kg = JSON.parse(spawnSync(bin, ["keygen", "--level", "65", "--t", "2", "--n", "3"], { encoding: "utf8" }).stdout);

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));

try {
  const headers = [];
  headers.push(await fetchSepolia());
  // second Sepolia sample a moment later (or same block — still a distinct attestation nonce via observedAt)
  await new Promise((r) => setTimeout(r, 1500));
  headers.push(await fetchSepolia());
  try {
    headers.push(await fetchBtcTestnet());
  } catch (err) {
    out.btcSkip = String(err.message || err).slice(0, 160);
  }

  for (const payload of headers) {
    const message = Buffer.from(canonical(payload), "utf8");
    const messageHex = message.toString("hex");
    const sign = JSON.parse(spawnSync(bin, ["sign-json"], {
      input: JSON.stringify({
        level: 65, pkHex: kg.pkHex, shareHex: kg.shareHex, active: [0, 1], messageHex, maxRetries: 5000,
      }),
      encoding: "utf8",
    }).stdout);
    const nobleOk = ml_dsa65.verify(
      Uint8Array.from(Buffer.from(sign.signatureHex, "hex")),
      Uint8Array.from(message),
      Uint8Array.from(Buffer.from(kg.pkHex, "hex")),
    );
    if (!nobleOk) throw new Error("noble verify failed for " + payload.chain);

    const note = {
      v: "q-vitrn/bridge-attest@1",
      chain: payload.chain,
      height: payload.height,
      blockHash: payload.blockHash,
      observedAt: payload.observedAt,
      source: String(payload.source).slice(0, 80),
      messageHash: sha384Text(canonical(payload)),
      pkHexPrefix: kg.pkHex.slice(0, 16),
      threshold: true,
      t: 2,
      n: 3,
      active: [0, 1],
      roundsRoot: sign.roundTranscripts?.roundsRoot ?? null,
      label: "desk-held test key",
      honesty: "bridge-pq-attest-desk",
    };
    let msg = JSON.stringify(note);
    if (Buffer.byteLength(msg) > 1024) {
      delete note.roundsRoot;
      delete note.source;
      msg = JSON.stringify(note);
    }
    const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(msg).execute(client);
    const receipt = await submit.getReceipt(client);
    out.attestations.push({
      chain: payload.chain,
      height: payload.height,
      blockHash: payload.blockHash,
      topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
      topicTx: submit.transactionId.toString(),
      nobleMlDsa65Verify: true,
      threshold: "2-of-3",
    });
  }
} finally {
  client.close();
}

mkdirSync("/tmp/qvitrn-demos", { recursive: true });
writeFileSync("/tmp/qvitrn-demos/bridge-attest-demo.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
