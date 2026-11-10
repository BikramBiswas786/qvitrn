/**
 * Seal a real sentence, write the ciphertext to a Hedera file, clear the file
 * key, read the ciphertext back, and open it with the ML-KEM secret.
 * The secret is not written to the report. Operator key comes from OP_KEY_FILE.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { generateVaultKeys, openVault, sealVault } from "../src/lib/qvitrn/vault-core.mjs";
import { anchorVaultNote, readPackageFile, writeFrozenPackage } from "../src/lib/qvitrn/vault-ledger.mjs";

const expected = "0x620b69e63699edf397146d1306e38fc9f289f981";
const key = readFileSync(process.env.OP_KEY_FILE, "utf8").trim().replace(/^0x/, "");
process.env.HEDERA_OPERATOR_KEY = key;
process.env.HEDERA_OPERATOR_ID = "0.0.10015230";

const uncompressed = secp256k1.getPublicKey(hexToBytes(key), false);
const address = `0x${bytesToHex(keccak_256(uncompressed.slice(1)).slice(-20))}`;
if (address !== expected) {
  console.error(`operator key address ${address} is not ${expected}`);
  process.exit(1);
}

const keys = generateVaultKeys();
const other = generateVaultKeys();
const text = "Clause 1. The file inside this vault is this sentence. A hash receipt is not this sentence.";
const bytes = new TextEncoder().encode(text);
const pack = await sealVault({
  name: "clause.txt",
  mime: "text/plain",
  bytes,
  recipientPublicKey: keys.kemPublicKey,
  signerPublicKey: keys.dsaPublicKey,
  signerSecretKey: keys.dsaSecretKey,
});
const local = await openVault(pack, keys.kemSecretKey);
if (!local.ok || new TextDecoder().decode(local.bytes) !== text) {
  console.error(local.detail || "local open mismatch");
  process.exit(1);
}
const wrong = await openVault(pack, other.kemSecretKey);
if (wrong.ok) {
  console.error("a different ML-KEM key opened the file");
  process.exit(1);
}

const written = await writeFrozenPackage(pack);
if (!written.ok) {
  console.error(written.detail);
  process.exit(1);
}
const read = await readPackageFile(written.fileId);
if (!read.ok) {
  console.error(read.detail);
  process.exit(1);
}
const again = await openVault(read.pack, keys.kemSecretKey);
const openedFromFile = again.ok && new TextDecoder().decode(again.bytes) === text;

let overwriteAfterFreeze = "not-tried";
if (written.frozen) {
  try {
    const sdk = await import("@hiero-ledger/sdk");
    const client = sdk.Client.forTestnet();
    client.setOperator(sdk.AccountId.fromString("0.0.10015230"), sdk.PrivateKey.fromStringECDSA(key));
    const tx = await new sdk.FileAppendTransaction()
      .setFileId(written.fileId)
      .setContents(Buffer.from("overwrite"))
      .setMaxTransactionFee(new sdk.Hbar(2))
      .execute(client);
    const receipt = await tx.getReceipt(client);
    overwriteAfterFreeze = receipt.status.toString();
    client.close();
  } catch (err) {
    overwriteAfterFreeze = String(err instanceof Error ? err.message : err).slice(0, 180);
  }
}

const note = await anchorVaultNote({
  v: "q-vitrn/vault@1",
  file: written.fileId,
  name: "clause.txt",
  plainBytes: bytes.length,
  plainSha384: pack.plainSha384,
  packSha384: written.packSha384,
  frozen: written.frozen,
  pay: "operator-roundtrip",
});

const report = {
  v: "q-vitrn/vault@1",
  at: new Date().toISOString(),
  plaintext: text,
  plainBytes: bytes.length,
  plainSha384: pack.plainSha384,
  packSha384: written.packSha384,
  fileId: written.fileId,
  fileBytes: written.bytes,
  frozen: written.frozen,
  freezeDetail: written.freezeDetail,
  overwriteAfterFreeze,
  createTx: written.createTx,
  topic: note.ok ? note.topic : "0.0.11345042",
  sequence: note.ok ? note.sequence : "",
  topicTx: note.ok ? note.tx : "",
  anchorDetail: note.ok ? "" : note.detail,
  openedFromFile,
  wrongKeyOpens: false,
  kem: "ML-KEM-768",
  cipher: "AES-256-GCM",
  sig: "ML-DSA-65",
  secretPublished: false,
  demoSentencePublishedHere: true,
};
writeFileSync(new URL("../public/papers/vault-roundtrip.json", import.meta.url), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ fileId: report.fileId, sequence: report.sequence, frozen: report.frozen, openedFromFile, overwriteAfterFreeze, anchorDetail: report.anchorDetail }, null, 2));
process.exit(openedFromFile && note.ok ? 0 : 1);
