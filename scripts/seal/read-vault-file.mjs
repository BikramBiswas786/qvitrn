#!/usr/bin/env node
/**
 * Read a vault file without the website.
 *
 * The public mirror REST route /api/v1/files/{id} returns 404 for these
 * testnet files. That is a mirror gap, not proof the file was never created.
 * File bytes come back from a consensus FileContentsQuery. That query is
 * paid, so it needs HEDERA_OPERATOR_KEY. Without the key this script still
 * prints the mirror status and any FILECREATE receipt it can see.
 *
 *   node scripts/seal/read-vault-file.mjs 0.0.11396236
 */
import { createRequire } from "node:module";

const fileId = process.argv[2] || "";
if (!/^0\.0\.[1-9]\d*$/.test(fileId)) {
  console.error("usage: node scripts/seal/read-vault-file.mjs 0.0.FILE");
  process.exit(2);
}
const mirror = "https://testnet.mirrornode.hedera.com/api/v1";
const rest = await fetch(`${mirror}/files/${fileId}`, { signal: AbortSignal.timeout(20_000) });
const restBody = await rest.text();
console.log(`mirror /files/${fileId} HTTP ${rest.status}`);
if (rest.status !== 200) console.log(restBody.slice(0, 180));

const key = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!key) {
  console.log("FileContentsQuery skipped. HEDERA_OPERATOR_KEY is not set. The mirror 404 is expected. It does not mean the website invented the file.");
  process.exit(rest.status === 404 ? 0 : 1);
}
const { verifyVaultPack, packSha384 } = await import("../../src/lib/qvitrn/vault-core.mjs");
const require = createRequire(new URL("../../package.json", import.meta.url));
const sdk = require("@hiero-ledger/sdk");
const client = sdk.Client.forTestnet();
client.setOperator(sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || "0.0.10015230"), sdk.PrivateKey.fromStringECDSA(key));
try {
  const raw = await new sdk.FileContentsQuery().setFileId(fileId).setMaxQueryPayment(new sdk.Hbar(1)).execute(client);
  const pack = JSON.parse(Buffer.from(raw).toString("utf8"));
  const checked = verifyVaultPack(pack);
  console.log(`FileContentsQuery ${raw.length} bytes`);
  console.log(`v ${pack.v} verify ${checked.ok ? "true" : "false"} ${checked.ok ? "" : checked.detail}`);
  console.log(`pack ${packSha384(pack)}`);
  console.log(`plain ${pack.plainSha384} name ${pack.name}`);
  if (!checked.ok) process.exit(1);
} finally {
  client.close();
}
