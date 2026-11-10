/**
 * Write a verified vault package onto a Hedera file, clear the file key, and
 * put a short note on the main topic. The mirror REST API does not return file
 * bytes. Reading them back is a paid FileContentsQuery.
 *
 * No TypeScript imports: the round-trip script loads this file directly.
 */
import { packBytes, packSha384, VAULT_LEDGER_MAX, VAULT_PACKAGE_MAX, VAULT_VERSION, verifyVaultPack } from "./vault-core.mjs";

const TOPIC_ID = "0.0.11345042";
const OPERATOR_ID = "0.0.10015230";
const FILE_CHUNK = 4096;

function operatorKey() {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

function redact(error) {
  const secret = operatorKey();
  let message = error instanceof Error ? error.message : String(error);
  if (secret && message.includes(secret)) message = message.split(secret).join("[redacted]");
  return message.slice(0, 280);
}

function chunksOf(bytes) {
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += FILE_CHUNK) chunks.push(bytes.subarray(offset, offset + FILE_CHUNK));
  return chunks;
}

export function operatorReady() {
  return Boolean(operatorKey());
}

async function clientOf() {
  const sdk = await import("@hiero-ledger/sdk");
  const client = sdk.Client.forTestnet();
  client.setOperator(sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID), sdk.PrivateKey.fromStringECDSA(operatorKey()));
  client.setDefaultMaxTransactionFee(new sdk.Hbar(20));
  return { sdk, client };
}

export async function writeFrozenPackage(pack) {
  const checked = verifyVaultPack(pack);
  if (!checked.ok) return { ok: false, detail: checked.detail };
  if (pack.plainBytes > VAULT_LEDGER_MAX) {
    return { ok: false, detail: `Ledger copy accepts up to ${VAULT_LEDGER_MAX} bytes. Download the package for a larger file.` };
  }
  if (!operatorReady()) return { ok: false, detail: "Operator key is not loaded, so the file cannot be written." };
  const bytes = packBytes(pack);
  if (bytes.length > VAULT_PACKAGE_MAX) return { ok: false, detail: `Package is over ${VAULT_PACKAGE_MAX} bytes.` };
  const { sdk, client } = await clientOf();
  try {
    const chunks = chunksOf(bytes);
    const created = await new sdk.FileCreateTransaction()
      .setKeys([sdk.PrivateKey.fromStringECDSA(operatorKey()).publicKey])
      .setFileMemo(VAULT_VERSION)
      .setExpirationTime(new sdk.Timestamp(Math.floor(Date.now() / 1000) + 30 * 86400, 0))
      .setContents(Buffer.from(chunks[0]))
      .setMaxTransactionFee(new sdk.Hbar(20))
      .execute(client);
    const fileReceipt = await created.getReceipt(client);
    const fileId = fileReceipt.fileId;
    if (fileReceipt.status.toString() !== "SUCCESS" || !fileId) {
      return { ok: false, detail: `File create ${fileReceipt.status.toString()}.` };
    }
    for (const chunk of chunks.slice(1)) {
      const appended = await new sdk.FileAppendTransaction()
        .setFileId(fileId)
        .setContents(Buffer.from(chunk))
        .setMaxTransactionFee(new sdk.Hbar(20))
        .execute(client);
      const appendReceipt = await appended.getReceipt(client);
      if (appendReceipt.status.toString() !== "SUCCESS") {
        return { ok: false, detail: `File append ${appendReceipt.status.toString()} after ${fileId.toString()} was created.`, fileId: fileId.toString() };
      }
    }
    let frozen = false;
    let freezeDetail = "";
    try {
      const cleared = await new sdk.FileUpdateTransaction().setFileId(fileId).setKeys([]).setMaxTransactionFee(new sdk.Hbar(5)).execute(client);
      const clearReceipt = await cleared.getReceipt(client);
      frozen = clearReceipt.status.toString() === "SUCCESS";
      freezeDetail = clearReceipt.status.toString();
    } catch (err) {
      freezeDetail = redact(err);
    }
    return {
      ok: true,
      fileId: fileId.toString(),
      frozen,
      freezeDetail,
      bytes: bytes.length,
      createTx: created.transactionId.toString(),
      packSha384: packSha384(pack),
    };
  } catch (err) {
    return { ok: false, detail: redact(err) };
  } finally {
    client.close();
  }
}

export async function readPackageFile(fileId) {
  if (!/^0\.0\.[1-9]\d*$/.test(fileId)) return { ok: false, detail: "File id must look like 0.0.123." };
  if (!operatorReady()) return { ok: false, detail: "Operator key is not loaded, so the file query cannot be paid." };
  const { sdk, client } = await clientOf();
  try {
    const raw = await new sdk.FileContentsQuery().setFileId(fileId).setMaxQueryPayment(new sdk.Hbar(1)).execute(client);
    const bytes = new Uint8Array(raw);
    let pack;
    try {
      pack = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return { ok: false, detail: "The file is not a vault package." };
    }
    const checked = verifyVaultPack(pack);
    if (!checked.ok) return { ok: false, detail: checked.detail };
    return { ok: true, pack, bytes: bytes.length, packSha384: packSha384(pack), source: "FileContentsQuery" };
  } catch (err) {
    return { ok: false, detail: redact(err) };
  } finally {
    client.close();
  }
}

export async function anchorVaultNote(note) {
  const body = JSON.stringify(note);
  if (new TextEncoder().encode(body).length > 1024) return { ok: false, detail: "Topic note is over 1,024 bytes." };
  if (!operatorReady()) return { ok: false, detail: "Operator key is not loaded." };
  const { sdk, client } = await clientOf();
  try {
    const submit = await new sdk.TopicMessageSubmitTransaction().setTopicId(TOPIC_ID).setMessage(body).execute(client);
    const receipt = await submit.getReceipt(client);
    if (receipt.status.toString() !== "SUCCESS") return { ok: false, detail: receipt.status.toString() };
    return {
      ok: true,
      topic: TOPIC_ID,
      sequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : "",
      tx: submit.transactionId.toString(),
    };
  } catch (err) {
    return { ok: false, detail: redact(err) };
  } finally {
    client.close();
  }
}

export { TOPIC_ID, OPERATOR_ID };
