/**
 * Write a verified vault package onto a Hedera file, clear the file key, and
 * put a short note on the main topic. The mirror REST API does not return file
 * bytes. Reading them back is a paid FileContentsQuery.
 *
 * No TypeScript imports: the round-trip script loads this file directly.
 */
import { packBytes, packSha384, HEDERA_FILE_MAX, VAULT_CHUNK_BYTES, VAULT_DESK_COPY_MAX, VAULT_PACKAGE_MAX, VAULT_VERSION, verifyVaultPack } from "./vault-core.mjs";

/**
 * @typedef {{ ok: false, detail: string, retry?: boolean, fileId?: string, size?: number }} LedgerFail
 * @typedef {Record<string, any>} VaultPack
 */

const TOPIC_ID = "0.0.11345042";
const OPERATOR_ID = "0.0.10015230";
const FILE_CHUNK = 4096;

function operatorKey() {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

/** @param {unknown} error */
function redact(error) {
  const secret = operatorKey();
  let message = error instanceof Error ? error.message : String(error);
  if (secret && message.includes(secret)) message = message.split(secret).join("[redacted]");
  return message.slice(0, 280);
}

/**
 * @param {number} byteLength
 * @returns {{ ok: true } | LedgerFail}
 */
export function ledgerAccepts(byteLength) {
  if (!Number.isInteger(byteLength) || byteLength < 1) return { ok: false, detail: "Package is empty." };
  if (byteLength > HEDERA_FILE_MAX) {
    return { ok: false, detail: `Hedera files stop at ${HEDERA_FILE_MAX} bytes. This package is larger. Keep the .qvault.` };
  }
  if (byteLength > VAULT_DESK_COPY_MAX) {
    return { ok: false, detail: `The desk-paid copy takes a package up to ${VAULT_DESK_COPY_MAX} bytes. This package is larger. Keep the .qvault.` };
  }
  return { ok: true };
}

/**
 * Interrupted append and a refreshed tab both land here. The ledger size is the next offset.
 * @param {{ size: number, offset: number, chunkLength: number, max?: number }} input
 * @returns {{ ok: true, next: number } | { ok: false, retry: boolean, detail: string }}
 */
export function appendDecision({ size, offset, chunkLength, max = HEDERA_FILE_MAX }) {
  if (!Number.isInteger(size) || !Number.isInteger(offset) || offset < 0 || size < 0) {
    return { ok: false, retry: false, detail: "Offset is not a byte count." };
  }
  if (!Number.isInteger(chunkLength) || chunkLength < 1 || chunkLength > VAULT_CHUNK_BYTES) {
    return { ok: false, retry: false, detail: `Chunk must be 1 to ${VAULT_CHUNK_BYTES} bytes.` };
  }
  if (size !== offset) return { ok: false, retry: true, detail: `File is at byte ${size}. Send that offset next.` };
  if (size + chunkLength > max) return { ok: false, retry: false, detail: `Hedera files stop at ${max} bytes.` };
  return { ok: true, next: size + chunkLength };
}

/**
 * A failed key-clear still returns the file. frozen is false until status is SUCCESS.
 * @param {unknown} status
 */
export function freezeOutcome(status) {
  const text = String(status ?? "").slice(0, 280);
  if (text === "SUCCESS") return { frozen: true, freezeDetail: "SUCCESS" };
  return { frozen: false, freezeDetail: text || "key clear failed" };
}

/** @param {Uint8Array} bytes */
function chunksOf(bytes) {
  /** @type {Uint8Array[]} */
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
  client.setDefaultMaxTransactionFee(new sdk.Hbar(50));
  return { sdk, client };
}

/**
 * @param {VaultPack} pack
 * @param {string} [txMemo]
 * @returns {Promise<LedgerFail | { ok: true, fileId: string, frozen: boolean, freezeDetail: string, bytes: number, createTx: string, packSha384: string }>}
 */
export async function writeFrozenPackage(pack, txMemo = "") {
  const checked = verifyVaultPack(pack);
  if (!checked.ok) return { ok: false, detail: checked.detail };
  const accepted = ledgerAccepts(packBytes(pack).length);
  if (!accepted.ok) return accepted;
  if (!operatorReady()) return { ok: false, detail: "Operator key is not loaded, so the file cannot be written." };
  const bytes = packBytes(pack);
  if (bytes.length > VAULT_PACKAGE_MAX) return { ok: false, detail: `Package is over ${VAULT_PACKAGE_MAX} bytes.` };
  const { sdk, client } = await clientOf();
  try {
    const chunks = chunksOf(bytes);
    const created = await new sdk.FileCreateTransaction()
      .setKeys([sdk.PrivateKey.fromStringECDSA(operatorKey()).publicKey])
      .setFileMemo(VAULT_VERSION)
      .setTransactionMemo(String(txMemo).slice(0, 100))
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
      frozen = freezeOutcome(clearReceipt.status.toString()).frozen;
      freezeDetail = freezeOutcome(clearReceipt.status.toString()).freezeDetail;
    } catch (err) {
      const outcome = freezeOutcome(redact(err));
      frozen = outcome.frozen;
      freezeDetail = outcome.freezeDetail;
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

/**
 * @param {string} fileId
 * @returns {Promise<LedgerFail | { ok: true, pack: VaultPack, bytes: number, packSha384: string, source: string }>}
 */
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

/**
 * Size of a begun file, so a repeated begin for the same payment resumes it.
 * @param {string} fileId
 * @param {string} packSha
 * @returns {Promise<LedgerFail | { ok: true, fileId: string, size: number }>}
 */
export async function vaultFileSize(fileId, packSha) {
  if (!operatorReady()) return { ok: false, detail: "Operator key is not loaded." };
  const { sdk, client } = await clientOf();
  try {
    const info = await new sdk.FileInfoQuery().setFileId(fileId).execute(client);
    if ((info.fileMemo || "") !== packSha) return { ok: false, detail: "This payment already opened a file for a different package. Do not pay again." };
    return { ok: true, fileId: String(fileId), size: Number(info.size) };
  } catch (err) {
    return { ok: false, detail: redact(err) };
  } finally {
    client.close();
  }
}

/**
 * @param {string} packSha
 * @param {string} [txMemo]
 * @returns {Promise<LedgerFail | { ok: true, fileId: string, size: number }>}
 */
export async function beginVaultFile(packSha, txMemo = "") {
  if (!/^[0-9a-f]{96}$/.test(packSha)) return { ok: false, detail: "Package hash is not SHA-384." };
  if (!operatorReady()) return { ok: false, detail: "Operator key is not loaded, so the file cannot be written." };
  const { sdk, client } = await clientOf();
  try {
    const created = await new sdk.FileCreateTransaction()
      .setKeys([sdk.PrivateKey.fromStringECDSA(operatorKey()).publicKey])
      .setFileMemo(packSha)
      .setTransactionMemo(String(txMemo).slice(0, 100))
      .setExpirationTime(new sdk.Timestamp(Math.floor(Date.now() / 1000) + 90 * 86400, 0))
      .setMaxTransactionFee(new sdk.Hbar(5))
      .execute(client);
    const receipt = await created.getReceipt(client);
    const fileId = receipt.fileId;
    if (receipt.status.toString() !== "SUCCESS" || !fileId) return { ok: false, detail: `File create ${receipt.status.toString()}.` };
    return { ok: true, fileId: fileId.toString(), size: 0 };
  } catch (err) {
    return { ok: false, detail: redact(err) };
  } finally {
    client.close();
  }
}

/**
 * @param {string} fileId
 * @param {string} packSha
 * @param {number} offset
 * @param {Uint8Array} chunk
 * @param {number} [max] the size declared when this payment opened the file
 * @returns {Promise<LedgerFail | { ok: true, fileId: string, size: number }>}
 */
export async function appendVaultChunk(fileId, packSha, offset, chunk, max = VAULT_DESK_COPY_MAX) {
  if (!/^0\.0\.[1-9]\d*$/.test(String(fileId))) return { ok: false, detail: "File id must look like 0.0.123." };
  if (!(chunk instanceof Uint8Array) || chunk.length < 1 || chunk.length > VAULT_CHUNK_BYTES) return { ok: false, detail: `Chunk must be 1 to ${VAULT_CHUNK_BYTES} bytes.` };
  if (!operatorReady()) return { ok: false, detail: "Operator key is not loaded." };
  const { sdk, client } = await clientOf();
  try {
    const info = await new sdk.FileInfoQuery().setFileId(fileId).execute(client);
    if ((info.fileMemo || "") !== packSha) return { ok: false, detail: "This file is not the package that was paid for." };
    const size = Number(info.size);
    const decision = appendDecision({ size, offset: Number(offset), chunkLength: chunk.length, max: Math.min(VAULT_DESK_COPY_MAX, Number(max) || 0) });
    if (!decision.ok) return { ok: false, retry: decision.retry, detail: decision.detail, fileId, size };
    let written = 0;
    for (let i = 0; i < chunk.length; i += FILE_CHUNK) {
      const piece = chunk.subarray(i, Math.min(i + FILE_CHUNK, chunk.length));
      const appended = await new sdk.FileAppendTransaction()
        .setFileId(fileId)
        .setContents(Buffer.from(piece))
        .setMaxTransactionFee(new sdk.Hbar(50))
        .execute(client);
      const receipt = await appended.getReceipt(client);
      if (receipt.status.toString() !== "SUCCESS") {
        return { ok: false, detail: `File append ${receipt.status.toString()} at byte ${size + written}.`, fileId, size: size + written };
      }
      written += piece.length;
    }
    return { ok: true, fileId, size: size + written };
  } catch (err) {
    return { ok: false, detail: redact(err) };
  } finally {
    client.close();
  }
}

/**
 * @param {string} fileId
 * @param {string} packSha
 * @returns {Promise<LedgerFail | { ok: true, fileId: string, frozen: boolean, freezeDetail: string, bytes: number, packSha384: string, plainBytes: number, plainSha384: string, name: string }>}
 */
export async function finishVaultFile(fileId, packSha) {
  const read = await readPackageFile(fileId);
  if (!read.ok) return read;
  if (read.packSha384 !== packSha) return { ok: false, detail: "The file bytes are not the package that was paid for." };
  if (!operatorReady()) return { ok: false, detail: "Operator key is not loaded." };
  const { sdk, client } = await clientOf();
  try {
    let frozen = false;
    let freezeDetail = "";
    try {
      const cleared = await new sdk.FileUpdateTransaction().setFileId(fileId).setKeys([]).setMaxTransactionFee(new sdk.Hbar(5)).execute(client);
      const receipt = await cleared.getReceipt(client);
      frozen = freezeOutcome(receipt.status.toString()).frozen;
      freezeDetail = freezeOutcome(receipt.status.toString()).freezeDetail;
    } catch (err) {
      const outcome = freezeOutcome(redact(err));
      frozen = outcome.frozen;
      freezeDetail = outcome.freezeDetail;
    }
    return { ok: true, fileId, frozen, freezeDetail, bytes: read.bytes, packSha384: read.packSha384, plainBytes: read.pack.plainBytes, plainSha384: read.pack.plainSha384, name: read.pack.name };
  } finally {
    client.close();
  }
}

/**
 * @param {Record<string, unknown>} note
 * @returns {Promise<LedgerFail | { ok: true, topic: string, sequence: string, tx: string }>}
 */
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
