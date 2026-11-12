#!/usr/bin/env node
/**
 * Prove a vault file without the website.
 *
 * The public mirror route /api/v1/files/{id} returns 404. That route does not
 * serve file bytes. This script still proves the file from public data:
 * the FILECREATE entity, the appends, the key-clear update, and the topic
 * note that names the payment. The same payment cannot open a second file.
 * Bytes, when a key is set, come from FileContentsQuery and must match the note.
 *
 *   node scripts/seal/read-vault-file.mjs 0.0.11396236
 */
import { createRequire } from "node:module";
import { scanVaultNotes } from "../../src/lib/qvitrn/vault-pay.mjs";

const fileId = process.argv[2] || "";
if (!/^0\.0\.[1-9]\d*$/.test(fileId)) {
  console.error("usage: node scripts/seal/read-vault-file.mjs 0.0.FILE");
  process.exit(2);
}

const OPERATOR = "0.0.10015230";
const TOPIC = "0.0.11345042";
const mirrorBase = "https://testnet.mirrornode.hedera.com/api/v1";

async function mirror(path) {
  const res = await fetch(`${mirrorBase}${path}`, { signal: AbortSignal.timeout(20_000) });
  if (res.status === 404) return null;
  if (!res.ok) return { __error: res.status };
  return res.json();
}

function nextPath(link) {
  if (!link) return "";
  const path = String(link).replace(/^https?:\/\/[^/]+/, "").replace(/^\/api\/v1/, "");
  return path.startsWith("/") ? path : "";
}

async function fileTxs(type) {
  const hits = [];
  let path = `/transactions?account.id=${OPERATOR}&transactiontype=${type}&limit=100&order=desc`;
  for (let page = 0; page < 15 && path; page++) {
    const body = await mirror(path);
    if (!body || body.__error) throw new Error(`${type} mirror ${body?.__error ?? "unread"}`);
    const rows = body.transactions ?? [];
    for (const tx of rows) if (tx.entity_id === fileId) hits.push(tx);
    if (type === "FILECREATE" && hits.length) break;
    if (type !== "FILECREATE" && hits.length && !rows.some((tx) => tx.entity_id === fileId)) break;
    path = nextPath(body.links?.next);
  }
  return hits;
}

const rest = await fetch(`${mirrorBase}/files/${fileId}`, { signal: AbortSignal.timeout(20_000) });
console.log(`mirror /files/${fileId} HTTP ${rest.status}`);
if (rest.status !== 404 && rest.status !== 200) console.log((await rest.text()).slice(0, 180));

const created = await fileTxs("FILECREATE");
const appended = await fileTxs("FILEAPPEND");
const updated = await fileTxs("FILEUPDATE");
const create = created.find((tx) => tx.result === "SUCCESS");
if (!create) {
  console.error(`No FILECREATE for ${fileId} on the mirror.`);
  process.exit(1);
}
console.log(`FILECREATE ${create.transaction_id} ${create.result} entity ${create.entity_id}`);
console.log(`FILEAPPEND ${appended.filter((tx) => tx.result === "SUCCESS").length} SUCCESS`);
console.log(`FILEUPDATE ${updated.filter((tx) => tx.result === "SUCCESS").length} SUCCESS`);

let note = null;
let path = `/topics/${TOPIC}/messages?limit=100&order=desc`;
for (let page = 0; page < 20 && path && !note; page++) {
  const body = await mirror(path);
  if (!body || body.__error) throw new Error(`topic mirror ${body?.__error ?? "unread"}`);
  for (const row of body.messages ?? []) {
    try {
      const parsed = JSON.parse(Buffer.from(row.message, "base64").toString("utf8"));
      if (parsed && parsed.file === fileId && String(parsed.v ?? "").startsWith("q-vitrn/vault@")) {
        note = { ...parsed, sequence: row.sequence_number };
        break;
      }
    } catch {
      // not a vault note
    }
  }
  path = nextPath(body.links?.next);
}
if (!note) {
  console.error(`No vault note for ${fileId} on topic ${TOPIC}.`);
  process.exit(1);
}
console.log(`topic ${TOPIC} #${note.sequence} pack ${note.packSha384}`);
console.log(`pay ${note.pay || ""} payTx ${note.payTx || ""} frozen ${note.frozen === true}`);

const again = await scanVaultNotes(mirror, TOPIC, [note.pay, note.payTx].filter(Boolean));
if (again !== fileId) {
  console.error(`Payment lookup returned ${again || "nothing"}, not ${fileId}. A second file could be opened.`);
  process.exit(1);
}
console.log(`second store refused: payment already stored ${again}`);

const key = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!key) {
  console.log("FileContentsQuery skipped. Set HEDERA_OPERATOR_KEY to compare the bytes with the topic hash.");
  process.exit(0);
}
const { verifyVaultPack, packSha384 } = await import("../../src/lib/qvitrn/vault-core.mjs");
const require = createRequire(new URL("../../package.json", import.meta.url));
const sdk = require("@hiero-ledger/sdk");
const client = sdk.Client.forTestnet();
client.setOperator(sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR), sdk.PrivateKey.fromStringECDSA(key));
try {
  const raw = await new sdk.FileContentsQuery().setFileId(fileId).setMaxQueryPayment(new sdk.Hbar(1)).execute(client);
  const pack = JSON.parse(Buffer.from(raw).toString("utf8"));
  const checked = verifyVaultPack(pack);
  const sha = packSha384(pack);
  console.log(`FileContentsQuery ${raw.length} bytes verify ${checked.ok ? "true" : "false"}`);
  console.log(`pack ${sha}`);
  if (!checked.ok) process.exit(1);
  if (sha !== note.packSha384) {
    console.error("File bytes do not match the topic note.");
    process.exit(1);
  }
  console.log("topic hash matches the file bytes");
} finally {
  client.close();
}
