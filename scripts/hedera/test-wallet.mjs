/**
 * Testnet-only writer for owner-run CLI scripts. Keys are read from files whose paths come from the
 * environment; nothing here prints or returns a key. The site's operator account is refused as payer.
 *   QV_PAYER_FILE   JSON with { wallets: [{ id, type, privHex }] } (or { accountId, privateKeyHex })
 *   QV_PAYER_ID     which account in that file pays
 *   QV_SUBMIT_FILE  JSON with { privateKey } for a key on the topic's submit key (witness topic only)
 */
import { readFileSync } from "node:fs";
import { AccountId, Client, PrivateKey, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";

export const OPERATOR_ID = "0.0.10015230";
export const MIRROR = "https://testnet.mirrornode.hedera.com";

/** @param {string} type @param {string} hex */
function keyOf(type, hex) {
  const h = String(hex).replace(/^0x/, "");
  return /ED25519/i.test(type) ? PrivateKey.fromStringED25519(h) : PrivateKey.fromStringECDSA(h);
}

export function loadWriter() {
  const file = process.env.QV_PAYER_FILE;
  const id = process.env.QV_PAYER_ID;
  if (!file || !id) throw new Error("set QV_PAYER_FILE and QV_PAYER_ID");
  if (id === OPERATOR_ID) throw new Error("the operator account is not used by these scripts");
  const data = JSON.parse(readFileSync(file, "utf8"));
  const w = (data.wallets ?? []).find((/** @type {any} */ x) => x.id === id) ?? (data.accountId === id ? { id, type: data.type ?? "ECDSA", privHex: data.privateKeyHex } : null);
  if (!w) throw new Error(`no key for ${id} in the payer file`);
  const payerKey = keyOf(w.type, w.privHex);
  const client = Client.forTestnet().setOperator(AccountId.fromString(id), payerKey);
  /** @type {PrivateKey | null} */
  let submitKey = null;
  if (process.env.QV_SUBMIT_FILE) {
    const s = JSON.parse(readFileSync(process.env.QV_SUBMIT_FILE, "utf8"));
    submitKey = keyOf(s.type ?? "ECDSA", s.privateKey ?? s.privateKeyHex);
  }
  return { client, payer: id, submitKey };
}

/**
 * Submit one message (at most 1,024 bytes, so one chunk). Returns sequence, transaction id, consensus.
 * @param {ReturnType<typeof loadWriter>} w @param {string} topic @param {Uint8Array | string} message
 */
export async function submitOne(w, topic, message) {
  const bytes = typeof message === "string" ? new TextEncoder().encode(message) : message;
  if (bytes.length > 1024) throw new Error("message over 1,024 bytes");
  let tx = new TopicMessageSubmitTransaction().setTopicId(topic).setMessage(bytes).setMaxChunks(1).freezeWith(w.client);
  if (w.submitKey) tx = await tx.sign(w.submitKey);
  const sent = await tx.execute(w.client);
  const receipt = await sent.getReceipt(w.client);
  if (receipt.status.toString() !== "SUCCESS" || !receipt.topicSequenceNumber) throw new Error(`submit ${receipt.status.toString()}`);
  return { sequence: Number(receipt.topicSequenceNumber.toString()), transactionId: sent.transactionId.toString() };
}

/** Mirror form of a transaction id: 0.0.x-sss-nnn. @param {string} id */
export const mirrorTxId = (id) => id.replace("@", "-").replace(/\.(\d+)$/, "-$1");

/**
 * Exact fees charged, read back from the mirror (tinybars). Retries while the mirror catches up.
 * @param {string[]} ids
 */
export async function feesOf(ids) {
  let total = 0;
  const rows = [];
  for (const id of ids) {
    let fee = null;
    for (let i = 0; i < 20 && fee === null; i++) {
      const res = await fetch(`${MIRROR}/api/v1/transactions/${mirrorTxId(id)}`);
      if (res.ok) {
        const body = await res.json();
        const t = body.transactions?.[0];
        if (t) fee = Number(t.charged_tx_fee);
      }
      if (fee === null) await new Promise((r) => setTimeout(r, 1500));
    }
    rows.push({ id, fee });
    total += fee ?? 0;
  }
  return { total, rows, hbar: total / 1e8 };
}
