import { LEGACY_MATERIAL_TOPIC_ID, MATERIAL_TOPIC_ID, OPERATOR_ID, TOKEN_ID, TOPIC_ID } from "./constants";
import { prepareJob, prepareSigned, type Prepared } from "./prepare";
import type { Royalty } from "./royalty";
import { buildMerkle, verifyMerkle } from "./merkle";
import { materialChunks, packMaterial, unpackMaterial } from "./material";
import { commitmentOf, rosterDocument, sigsDocument } from "./anchor";
import { verifyMlDsa65 } from "./mldsa";
import { sha384Hex, sha384Text } from "./hash";
import { toHex, utf8 } from "./bytes";
import { judgeReceipt, receiptCanonical } from "./fault";
import { isTrustedTopicWriter, messagePayer } from "./topic-trust.mjs";
import { sharedPayeeCapDetail } from "../hub/limits.mjs";
import { hubAnchorFromRow } from "../hub/evidence.mjs";

type SdkClient = { close(): void };
type SdkReceipt = {
  status: { toString(): string };
  topicSequenceNumber: { toString(): string } | null;
  topicRunningHash: Uint8Array | null;
  fileId?: { toString(): string };
};
type SdkTx = {
  transactionId: { toString(): string };
  getReceipt(client: SdkClient): Promise<SdkReceipt>;
};

function operatorKey(): string {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

/** The key that matches the operator account. Hex ECDSA, or the DER form. */
async function operatorPrivateKey(sdk: typeof import("@hiero-ledger/sdk")) {
  const raw = operatorKey();
  const accountId = process.env.HEDERA_OPERATOR_ID || OPERATOR_ID;
  const candidates = [tryKey(sdk, "ecdsa", raw), tryKey(sdk, "der", raw), tryKey(sdk, "ed25519", raw)].filter(Boolean);
  if (!candidates.length) throw new Error("The desk key could not be read.");
  let onchain = "";
  try {
    const response = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${accountId}`);
    if (response.ok) {
      const body = (await response.json()) as { key?: { key?: string } };
      onchain = (body.key?.key || "").toLowerCase();
    }
  } catch {
    onchain = "";
  }
  const match = candidates.find((key) => key && key.publicKey.toStringRaw().toLowerCase() === onchain);
  if (onchain && !match) {
    throw new Error(`The desk key does not match ${accountId}. Nothing was submitted.`);
  }
  return match || candidates[0];
}

function tryKey(sdk: typeof import("@hiero-ledger/sdk"), kind: "ecdsa" | "der" | "ed25519", raw: string) {
  try {
    if (kind === "ecdsa") return sdk.PrivateKey.fromStringECDSA(raw);
    if (kind === "der") return sdk.PrivateKey.fromStringDer(raw);
    return sdk.PrivateKey.fromStringED25519(raw);
  } catch {
    return null;
  }
}

/**
 * Publish bytes as chunked messages on the material topic. The mirror serves topic messages for
 * free (it does not serve file contents), and a 5 KB key + signature costs a few cents of HBAR
 * instead of about 7 HBAR as an HFS file. Returns "topic/firstSequence/chunks/validStart".
 * QVITRN_MATERIAL=file keeps the older HFS-file mode.
 */
async function writeMaterial(
  sdk: typeof import("@hiero-ledger/sdk"),
  client: SdkClient,
  bytes: Uint8Array,
): Promise<{ field: "mat" | "file"; value: string }> {
  if (process.env.QVITRN_MATERIAL === "file") return { field: "file", value: await writePublicFile(sdk, client, bytes) };
  const total = Math.max(1, Math.ceil(bytes.length / 1024));
  // The material topic has a submit key this desk account does not hold. The main topic does not.
  const topic = sdk.TopicId.fromString(TOPIC_ID);
  const tx = (await new sdk.TopicMessageSubmitTransaction()
    .setTopicId(topic)
    .setMessage(Buffer.from(bytes))
    .setMaxChunks(total + 1)
    .execute(client as never)) as SdkTx;
  const receipt = await tx.getReceipt(client);
  if (receipt.status.toString() !== "SUCCESS" || !receipt.topicSequenceNumber) throw new Error(receipt.status.toString());
  const validStart = tx.transactionId.toString().split("@")[1] ?? "";
  return { field: "mat", value: `${TOPIC_ID}/${receipt.topicSequenceNumber.toString()}/${total}/${validStart}` };
}

/** Read material written by writeMaterial from the public mirror. Null if not there (yet). */
export async function readMaterial(mat: string): Promise<Uint8Array | null> {
  const m = /^(0\.0\.\d+)\/(\d+)\/(\d+)\/(\d+\.\d+)$/.exec(mat);
  if (!m || (m[1] !== MATERIAL_TOPIC_ID && m[1] !== LEGACY_MATERIAL_TOPIC_ID && m[1] !== TOPIC_ID)) return null;
  const [, topic, first, totalText, validStart] = m;
  const total = Number(totalText);
  if (total < 1 || total > 20) return null;
  const res = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/topics/${topic}/messages?sequencenumber=gte:${first}&limit=${total + 10}&order=asc`);
  if (!res.ok) return null;
  const body = (await res.json()) as {
    messages?: {
      message?: string;
      sequence_number?: number;
      payer_account_id?: string;
      chunk_info?: { number?: number; total?: number; initial_transaction_id?: { transaction_valid_start?: string; account_id?: string } } | null;
    }[];
  };
  const rows: { n: number; b: Buffer }[] = [];
  const seen = new Set<number>();
  for (const row of body.messages ?? []) {
    const info = row.chunk_info;
    if (!row.message) continue;
    // Only desk accounts write Q-VITRN material.
    if (!isTrustedTopicWriter(messagePayer(row))) continue;
    if (total === 1 && (!info || info.total === 1)) {
      const matches = info ? info.initial_transaction_id?.transaction_valid_start === validStart : row.sequence_number === Number(first);
      if (matches) rows.push({ n: 1, b: Buffer.from(row.message, "base64") });
      if (rows.length) break;
      continue;
    }
    if (!info || info.total !== total || info.initial_transaction_id?.transaction_valid_start !== validStart || !info.number) continue;
    if (seen.has(info.number)) return null; // a duplicate chunk number means the material is ambiguous
    seen.add(info.number);
    rows.push({ n: info.number, b: Buffer.from(row.message, "base64") });
  }
  if (rows.length !== total) return null;
  rows.sort((a, b) => a.n - b.n);
  return new Uint8Array(Buffer.concat(rows.map((r) => r.b)));
}

export function operatorReady(): boolean {
  return Boolean(process.env.HEDERA_OPERATOR_ID && operatorKey());
}

async function writePublicFile(
  sdk: typeof import("@hiero-ledger/sdk"),
  client: SdkClient,
  bytes: Uint8Array,
): Promise<string> {
  const chunks = materialChunks(bytes);
  // File fees scale with bytes x lifetime. The SDK default is about 91 days (about 7.3 HBAR for one
  // ML-DSA-65 key + signature). 30 days keeps the material fetchable for any audit window the desk
  // promises at about a third of the cost; the SHA-384 on the topic outlives the file either way.
  const days = Math.max(1, Math.min(90, Number(process.env.QVITRN_FILE_DAYS ?? 30) || 30));
  const deskKey = await operatorPrivateKey(sdk);
  const created = await new sdk.FileCreateTransaction()
    .setKeys([deskKey.publicKey])
    .setExpirationTime(new sdk.Timestamp(Math.floor(Date.now() / 1000) + days * 86400, 0))
    .setContents(Buffer.from(chunks[0]))
    .setMaxTransactionFee(new sdk.Hbar(20))
    .execute(client as never);
  const fileReceipt = await created.getReceipt(client as never);
  const fileId = fileReceipt.fileId;
  if (fileReceipt.status.toString() !== "SUCCESS" || !fileId) {
    throw new Error(fileReceipt.status.toString());
  }
  for (const chunk of chunks.slice(1)) {
    const appended = await new sdk.FileAppendTransaction()
      .setFileId(fileId)
      .setContents(Buffer.from(chunk))
      .setMaxTransactionFee(new sdk.Hbar(20))
      .execute(client as never);
    const appendReceipt = await appended.getReceipt(client as never);
    if (appendReceipt.status.toString() !== "SUCCESS") throw new Error(appendReceipt.status.toString());
  }
  // Optional freeze. Commit ac41aa4 dropped the key on every file because it assumed the public mirror
  // serves keyless files. It does not: the mirror REST API returns no file contents either way
  // (see /api/segwit?file= for the paid query). Freezing only adds one FileUpdate per stamp, makes the
  // file impossible to delete, and turned a stamp into a failure if that extra transaction failed.
  // The SHA-384 on the topic already detects any change to the bytes. So the default is the prior
  // behaviour (operator-keyed file). Set QVITRN_FREEZE_PUBLIC_FILES=1 to freeze, best effort.
  if (process.env.QVITRN_FREEZE_PUBLIC_FILES === "1") {
    try {
      const cleared = await new sdk.FileUpdateTransaction()
        .setFileId(fileId)
        .setKeys([])
        .setMaxTransactionFee(new sdk.Hbar(5))
        .execute(client as never);
      await cleared.getReceipt(client as never);
    } catch {
      // The file and its topic hash are already written. A failed freeze must not fail the stamp.
    }
  }
  return fileId.toString();
}

export async function demonstrateOmission(label: string): Promise<
  | { ok: true; fault: boolean; detail: string; leaf: string; root: string; moved: false }
  | { ok: false; detail: string }
> {
  if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded, so a receipt cannot be signed." };
  const kept = [sha384Text("kept-a"), sha384Text("kept-b"), sha384Text("kept-c")];
  const tree = buildMerkle(kept);
  if (!tree.ok) return { ok: false, detail: tree.detail };
  const leaf = sha384Text(label);
  const sdk = await import("@hiero-ledger/sdk");
  const key = await operatorPrivateKey(sdk);
  const message = receiptCanonical({ v: "q-vitrn/receipt@1", leaf, root: tree.root });
  const signature = key.sign(message);
  const judged = judgeReceipt({
    leaf,
    claimedRoot: tree.root,
    anchoredRoot: tree.root,
    proof: [],
    signatureOk: key.publicKey.verify(message, signature),
  });
  return { ok: true, fault: judged.fault, detail: judged.detail, leaf, root: tree.root, moved: false };
}

export type Settlement =
  | {
      status: "settled";
      tokenId: string;
      mintTx: string;
      transferTx: string | null;
      gross: number;
      fee: number;
      net: number;
      payee: string;
    }
  | { status: "not_minted"; detail: string; tokenId: string; payee: string }
  | { status: "settlement_failed"; detail: string; tokenId: string };

export type AnchorResult =
  | { status: "prepared"; reason: string; bytes: number }
  | { status: "rejected"; detail: string }
  | {
      status: "anchored";
      topicId: string;
      transactionId: string;
      sequence: string | null;
      runningHash: string | null;
      bytes: number;
      settlement: Settlement;
    }
  | { status: "submit_failed"; detail: string; transactionId?: string };

function scrub(err: unknown): string {
  const secret = operatorKey();
  let message = err instanceof Error ? err.message : "network_error";
  if (secret && message.includes(secret)) message = message.split(secret).join("[redacted]");
  return message.slice(0, 280);
}

type HederaSdk = typeof import("@hiero-ledger/sdk");

async function settleRoyalty(
  sdk: HederaSdk,
  client: InstanceType<HederaSdk["Client"]>,
  royalty: Royalty,
  payee: string,
): Promise<Settlement> {
  const { grossMicroUsd, feeMicroUsd, netMicroUsd } = royalty;
  if (grossMicroUsd === 0) {
    return {
      status: "settled",
      tokenId: TOKEN_ID,
      mintTx: "",
      transferTx: null,
      gross: 0,
      fee: 0,
      net: 0,
      payee,
    };
  }
  return {
    status: "not_minted",
    tokenId: TOKEN_ID,
    payee,
    detail: "The payee signature matched. This route does not mint. The operator supply key is not used.",
  };
}

export async function submitAnchor(input: {
  intent: unknown;
  publicKeyHex: string;
  signatureHex: string;
}): Promise<AnchorResult> {
  const prepared = prepareSigned(input);
  if (!prepared.ok) return { status: "rejected", detail: prepared.detail };
  return publish(prepared.prepared);
}

export async function submitJob(input: {
  job: unknown;
  publicKeyHex: string;
  signatureHex: string;
  payerSignatureHex?: string;
  /** The desk's own job key (record_job): shared by every user, so it is not a per-user key limit. */
  deskKey?: boolean;
}): Promise<AnchorResult> {
  const prepared = prepareJob(input);
  if (!prepared.ok) return { status: "rejected", detail: prepared.detail };
  if (prepared.prepared.royalty.grossMicroUsd > 0) {
    const nonce = typeof (input.job as { nonce?: unknown })?.nonce === "string" ? (input.job as { nonce: string }).nonce : "";
    const { assertPayerSigned } = await import("./payer.server");
    const gate = await assertPayerSigned({
      accountId: prepared.prepared.payeeAccountId,
      grossMicroUsd: prepared.prepared.royalty.grossMicroUsd,
      nonce,
      signatureHex: input.payerSignatureHex ?? "",
    });
    if (!gate.ok) return { status: "rejected", detail: gate.detail };
    // A payee signature authorizes one job: its nonce is used once.
    try {
      const { payerOnceStore } = await import("./payer-once.mjs");
      const store = await payerOnceStore();
      const fresh = await store.claimOnce(`payer:${prepared.prepared.payeeAccountId}:${nonce}`, 30 * 24 * 60 * 60 * 1000);
      if (!fresh) return { status: "rejected", detail: "This payee signature was already used for a job. Sign a new job. Nothing was minted." };
    } catch {
      return { status: "rejected", detail: "The replay guard did not answer. Nothing was minted." };
    }
  }
  return publish(prepared.prepared, input.deskKey === true);
}

const RESERVE_TINY = 5 * 1e8;
/**
 * Seal limits (redesigned after the E2E run on 9 Nov 2026).
 *
 * The old design counted every message on the main topic in the last hour against one global
 * cap of 60, read from a single mirror page of 100. A few active users (or one tester) took
 * sealing down for everyone for the rest of the hour. Now:
 * - per account (payee): 20 seals per rolling hour, counted durably from the mirror;
 * - per signing key: 6 per hour (a key bound to one payee, as before);
 * - global: 600 per hour (10x the old cap), counted across up to 7 mirror pages, only as a
 *   backstop against a flood of fresh accounts. The operator HBAR reserve still applies.
 * One busy account never blocks another one.
 */
export const SEAL_LIMITS = { perAccountPerHour: 20, perKeyPerHour: 6, globalPerHour: 600 } as const;
const HOUR_CAP = SEAL_LIMITS.globalPerHour;
const PAYEE_CAP = SEAL_LIMITS.perAccountPerHour;
const PK_CAP = SEAL_LIMITS.perKeyPerHour;

function allowlist(): string[] | null {
  const raw = process.env.HEDERA_PAYEE_ALLOWLIST;
  if (raw === undefined || raw.trim() === "" || raw.trim() === "*") return null;
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function minutesUntil(oldestInWindow: number): number {
  return Math.max(1, Math.ceil((oldestInWindow + 3600 - Date.now() / 1000) / 60));
}

/** Read-only check of the seal limits for one account (no writes, nothing charged). */
export async function sealPrecheck(input: { payee: string; pk?: string }): Promise<{ ok: true } | { ok: false; detail: string }> {
  if (!/^0\.0\.[1-9][0-9]{0,9}$/.test(input.payee)) return { ok: false, detail: "Account id looks like 0.0.123." };
  if (!operatorReady()) return { ok: false, detail: "The desk operator is not configured on this deployment." };
  const blocked = await guardPublish({ payee: input.payee, pk: input.pk });
  return blocked ? { ok: false, detail: blocked } : { ok: true };
}

async function guardPublish(input: { payee: string; intentHash?: string; pk?: string }): Promise<string | null> {
  const allowed = allowlist();
  if (allowed && !allowed.includes(input.payee)) {
    return "That payee is not on the operator allowlist.";
  }
  try {
    const mirror = "https://testnet.mirrornode.hedera.com";
    const feeAccount = process.env.HEDERA_OPERATOR_ID || OPERATOR_ID;
    const [account, payeeAccount] = await Promise.all([
      fetch(`${mirror}/api/v1/accounts/${feeAccount}?transactions=false`),
      fetch(`${mirror}/api/v1/accounts/${input.payee}?transactions=false`),
    ]);
    if (!account.ok) return "The operator account could not be read.";
    const accountBody = (await account.json()) as { balance?: { balance?: number } };
    const tiny = accountBody.balance?.balance;
    if (typeof tiny !== "number" || tiny < RESERVE_TINY) {
      return "Operator reserve is held. The desk will not spend the last 5 ℏ.";
    }
    if (!payeeAccount.ok) return "That account is not on testnet.";
    const hourAgo = Date.now() / 1000 - 3600;
    let url: string | null = `${mirror}/api/v1/topics/${TOPIC_ID}/messages?timestamp=gte:${hourAgo.toFixed(0)}&limit=100&order=desc`;
    let recent = 0;
    let same = 0;
    let sameKey = 0;
    let oldestSame = Infinity;
    let oldestKey = Infinity;
    let pages = 0;
    while (url && pages < 7) {
      const topic = await fetch(url);
      if (!topic.ok) return "The topic could not be read.";
      const topicBody = (await topic.json()) as {
        messages?: { consensus_timestamp: string; message: string }[];
        links?: { next?: string | null };
      };
      for (const row of topicBody.messages ?? []) {
        const seconds = Number(row.consensus_timestamp.split(".")[0]);
        recent += 1;
        let body: { payee?: string; intent?: string; pk?: string };
        try {
          body = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as { payee?: string; intent?: string; pk?: string };
        } catch {
          continue;
        }
        if (input.intentHash && body.intent === input.intentHash) return "This signed intent was already anchored.";
        if (input.pk && body.pk === input.pk && body.payee && body.payee !== input.payee) {
          return "This signing key is bound to a different payee.";
        }
        if (body.payee === input.payee) {
          same += 1;
          oldestSame = Math.min(oldestSame, seconds);
        }
        if (input.pk && body.pk === input.pk) {
          sameKey += 1;
          oldestKey = Math.min(oldestKey, seconds);
        }
      }
      url = topicBody.links?.next ? `${mirror}${topicBody.links.next}` : null;
      pages += 1;
    }
    if (same >= PAYEE_CAP && input.payee === OPERATOR_ID) {
      // Every free hub desk writes under the operator, so this allowance is shared, not "your account".
      return sharedPayeeCapDetail(PAYEE_CAP, minutesUntil(oldestSame));
    }
    if (same >= PAYEE_CAP) {
      return `Your account ${input.payee} already has ${same} seals in the last hour (limit ${PAYEE_CAP} per account). Other accounts are not affected. Try again in about ${minutesUntil(oldestSame)} min.`;
    }
    if (input.pk && sameKey >= PK_CAP) {
      return `This signing key already has ${sameKey} seals in the last hour (limit ${PK_CAP} per key). Cut a new key, or try again in about ${minutesUntil(oldestKey)} min.`;
    }
    if (recent >= HOUR_CAP) {
      return `The desk is at its safety backstop of ${HOUR_CAP} seals per hour across all users. Try again in a few minutes; nothing was charged by this check.`;
    }
    return null;
  } catch {
    return "The mirror node did not answer.";
  }
}

async function publish(prepared: Prepared, deskKey = false): Promise<AnchorResult> {
  const bytes = prepared.anchorBytes;
  if (!operatorReady()) return { status: "prepared", reason: "operator_unset", bytes };
  let preview: { intent?: string; pk?: string };
  try {
    preview = JSON.parse(prepared.anchorJson) as { intent?: string; pk?: string };
  } catch {
    return { status: "rejected", detail: "The anchor JSON is not readable." };
  }
  const blocked = await guardPublish({
    payee: prepared.payeeAccountId,
    intentHash: preview.intent,
    pk: deskKey ? undefined : preview.pk,
  });
  if (blocked) return { status: "rejected", detail: blocked };

  try {
    const sdk = await import("@hiero-ledger/sdk");
    const { bytesToHex } = await import("@noble/hashes/utils.js");
    const client = sdk.Client.forTestnet();
    client.setOperator(
      sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
      await operatorPrivateKey(sdk),
    );
    client.setDefaultMaxTransactionFee(new sdk.Hbar(5));
    try {
      const packed = packMaterial(prepared.message, prepared.publicKey, prepared.signature);
      const material = await writeMaterial(sdk, client, packed);
      const anchor = JSON.parse(prepared.anchorJson) as Record<string, unknown>;
      anchor[material.field] = material.value;
      const anchorJson = JSON.stringify(anchor);
      const tx = (await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(anchorJson)
        .execute(client)) as SdkTx;
      const receipt = await tx.getReceipt(client);
      const networkStatus = receipt.status.toString();
      const transactionId = tx.transactionId.toString();
      if (networkStatus !== "SUCCESS") {
        return { status: "submit_failed", detail: networkStatus, transactionId };
      }
      const settlement = await settleRoyalty(sdk, client, prepared.royalty, prepared.payeeAccountId);
      return {
        status: "anchored",
        topicId: TOPIC_ID,
        transactionId,
        sequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : null,
        runningHash: receipt.topicRunningHash ? bytesToHex(receipt.topicRunningHash) : null,
        bytes: Buffer.byteLength(anchorJson),
        settlement,
      };
    } finally {
      client.close();
    }
  } catch (err) {
    return { status: "submit_failed", detail: scrub(err) };
  }
}

export async function submitRollup(input: {
  leaves: string[];
  payee: string;
}): Promise<
  | {
      status: "anchored";
      topicId: string;
      transactionId: string;
      sequence: string | null;
      root: string;
      bytes: number;
      fileId: string;
      proofs: { leaf: string; proof: string[] }[];
    }
  | { status: "prepared"; reason: string; bytes: number }
  | { status: "rejected"; detail: string }
  | { status: "submit_failed"; detail: string; transactionId?: string }
> {
  if (!/^0\.0\.[1-9][0-9]{0,9}$/.test(input.payee)) {
    return { status: "rejected", detail: "Account id looks like 0.0.123." };
  }
  const tree = buildMerkle(input.leaves);
  if (!tree.ok) return { status: "rejected", detail: tree.detail };
  const anchorJson = JSON.stringify({
    v: "q-vitrn/rollup@1",
    root: tree.root,
    n: input.leaves.length,
    payee: input.payee,
  });
  const bytes = Buffer.byteLength(anchorJson);
  if (!operatorReady()) return { status: "prepared", reason: "operator_unset", bytes };
  const blocked = await guardPublish({ payee: input.payee });
  if (blocked) return { status: "rejected", detail: blocked };
  try {
    const sdk = await import("@hiero-ledger/sdk");
    const client = sdk.Client.forTestnet();
    client.setOperator(
      sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
      await operatorPrivateKey(sdk),
    );
    client.setDefaultMaxTransactionFee(new sdk.Hbar(5));
    try {
      const proofBytes = Buffer.from(
        JSON.stringify({ v: "q-vitrn/rollup-file@1", root: tree.root, proofs: tree.ordered }),
      );
      const material = await writeMaterial(sdk, client, proofBytes);
      const fileId = material.value;
      const message = JSON.stringify({
        v: "q-vitrn/rollup@1",
        root: tree.root,
        n: input.leaves.length,
        payee: input.payee,
        [material.field]: material.value,
      });
      const tx = (await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(message)
        .execute(client)) as SdkTx;
      const receipt = await tx.getReceipt(client);
      const networkStatus = receipt.status.toString();
      const transactionId = tx.transactionId.toString();
      if (networkStatus !== "SUCCESS") {
        return { status: "submit_failed", detail: networkStatus, transactionId };
      }
      return {
        status: "anchored",
        topicId: TOPIC_ID,
        transactionId,
        sequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : null,
        root: tree.root,
        bytes: Buffer.byteLength(message),
        fileId,
        proofs: tree.ordered,
      };
    } finally {
      client.close();
    }
  } catch (err) {
    return { status: "submit_failed", detail: scrub(err) };
  }
}

export async function verifyRollup(input: {
  sequence: string;
  leaf: string;
  proof: string[];
}): Promise<{ ok: true; root: string; sequence: number } | { ok: false; detail: string }> {
  if (!/^[1-9][0-9]{0,9}$/.test(input.sequence)) {
    return { ok: false, detail: "Sequence must be a topic number." };
  }
  try {
    const response = await fetch(
      `https://testnet.mirrornode.hedera.com/api/v1/topics/${TOPIC_ID}/messages/${input.sequence}`,
    );
    if (!response.ok) return { ok: false, detail: "That sequence is not on the topic." };
    const row = (await response.json()) as { sequence_number?: number; message?: string; payer_account_id?: string };
    if (typeof row.message !== "string" || typeof row.sequence_number !== "number") {
      return { ok: false, detail: "The mirror did not return a message." };
    }
    if (!isTrustedTopicWriter(messagePayer(row))) {
      return { ok: false, detail: `That sequence was written by ${messagePayer(row) || "an unknown account"}, not a Q-VITRN desk account. It is not a desk rollup root.` };
    }
    const text = Buffer.from(row.message, "base64").toString("utf8");
    let body: { v?: string; root?: string };
    try {
      body = JSON.parse(text) as { v?: string; root?: string };
    } catch {
      return { ok: false, detail: "That sequence is not a rollup message." };
    }
    if (body.v !== "q-vitrn/rollup@1" || typeof body.root !== "string") {
      return { ok: false, detail: "That sequence is a seal, not a rollup root." };
    }
    if (!verifyMerkle(input.leaf, input.proof, body.root)) {
      return { ok: false, detail: "This leaf is not in that root." };
    }
    return { ok: true, root: body.root, sequence: row.sequence_number };
  } catch {
    return { ok: false, detail: "The mirror node did not answer." };
  }
}

export async function readVerified(sequence: string): Promise<
  | {
      ok: true;
      sequence: number;
      consensus: string;
      anchor: unknown;
      verified: boolean | null;
      detail: string;
      publicKeyHex?: string;
      signatureHex?: string;
      proofs?: { leaf: string; proof: string[] }[];
    }
  | { ok: false; detail: string }
> {
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Sequence must be a topic number." };
  try {
    const response = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/topics/${TOPIC_ID}/messages/${sequence}`);
    if (!response.ok) return { ok: false, detail: "That sequence is not on the topic." };
    const row = (await response.json()) as { sequence_number?: number; consensus_timestamp?: string; message?: string; payer_account_id?: string };
    if (typeof row.message !== "string" || typeof row.sequence_number !== "number") {
      return { ok: false, detail: "The mirror did not return a message." };
    }
    const text = Buffer.from(row.message, "base64").toString("utf8");
    let anchor: { v?: string; intent?: string; sig?: string; pk?: string; file?: string; mat?: string };
    try {
      anchor = JSON.parse(text) as { v?: string; intent?: string; sig?: string; pk?: string; file?: string; mat?: string };
    } catch {
      return { ok: false, detail: "That sequence is not JSON." };
    }
    const payer = messagePayer(row);
    if (!isTrustedTopicWriter(payer)) {
      return {
        ok: true,
        sequence: row.sequence_number,
        consensus: row.consensus_timestamp ?? "",
        anchor,
        verified: false,
        detail: `Written by ${payer || "an unknown account"}, not a Q-VITRN desk account. The topic is open to anyone, so this is not a desk record.`,
      };
    }
    if (anchor.v === "q-vitrn/rollup@1" && anchor.mat) {
      const bytes = await readMaterial(anchor.mat);
      if (!bytes) {
        return { ok: true, sequence: row.sequence_number, consensus: row.consensus_timestamp ?? "", anchor, verified: null, detail: "The rollup proofs are not on the mirror yet." };
      }
      const parsed = JSON.parse(Buffer.from(bytes).toString("utf8")) as { proofs?: { leaf: string; proof: string[] }[] };
      return { ok: true, sequence: row.sequence_number, consensus: row.consensus_timestamp ?? "", anchor, verified: null, detail: "Rollup proofs are on the material topic. They are hashes, not the original lines.", proofs: parsed.proofs };
    }
    if (anchor.mat) {
      const bytes = await readMaterial(anchor.mat);
      const packedMat = bytes ? unpackMaterial(bytes) : null;
      if (!packedMat) {
        return { ok: true, sequence: row.sequence_number, consensus: row.consensus_timestamp ?? "", anchor, verified: false, detail: bytes ? "The material is not q-vitrn material." : "The material is not on the mirror yet." };
      }
      const okSig = verifyMlDsa65(packedMat.signature, packedMat.message, packedMat.publicKey);
      const okIntent = sha384Hex(packedMat.message) === anchor.intent;
      const okSigs = commitmentOf(sigsDocument(packedMat.publicKey, packedMat.signature)) === anchor.sig;
      const okPk = commitmentOf(rosterDocument(packedMat.publicKey)) === anchor.pk;
      const all = okSig && okIntent && okSigs && okPk;
      return {
        ok: true,
        sequence: row.sequence_number,
        consensus: row.consensus_timestamp ?? "",
        anchor,
        verified: all,
        detail: all ? "Signature, public key, and topic commitments match (material read free from the mirror)." : "The published material does not match the topic.",
        publicKeyHex: toHex(packedMat.publicKey),
        signatureHex: toHex(packedMat.signature),
      };
    }
    if (anchor.v === "q-vitrn/rollup@1" && anchor.file) {
      const stored = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/files/${anchor.file}`);
      if (!stored.ok) {
        return {
          ok: true,
          sequence: row.sequence_number,
          consensus: row.consensus_timestamp ?? "",
          anchor,
          verified: null,
          detail: "The rollup file is not on the mirror yet.",
        };
      }
      const storedBody = (await stored.json()) as { contents?: string };
      if (typeof storedBody.contents !== "string") return { ok: false, detail: "The mirror did not return the rollup file." };
      const parsed = JSON.parse(Buffer.from(storedBody.contents, "base64").toString("utf8")) as {
        proofs?: { leaf: string; proof: string[] }[];
      };
      return {
        ok: true,
        sequence: row.sequence_number,
        consensus: row.consensus_timestamp ?? "",
        anchor,
        verified: null,
        detail: "Rollup proofs are in the public file. They are hashes, not the original lines.",
        proofs: parsed.proofs,
      };
    }
    if (!anchor.file) {
      return {
        ok: true,
        sequence: row.sequence_number,
        consensus: row.consensus_timestamp ?? "",
        anchor,
        verified: null,
        detail: "No material file on this message. The signature was not published.",
      };
    }
    const file = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/files/${anchor.file}`);
    if (!file.ok) {
      return {
        ok: true,
        sequence: row.sequence_number,
        consensus: row.consensus_timestamp ?? "",
        anchor,
        verified: false,
        detail: "The material file is not on the mirror yet.",
      };
    }
    const fileBody = (await file.json()) as { contents?: string };
    if (typeof fileBody.contents !== "string") {
      return { ok: false, detail: "The mirror did not return file contents." };
    }
    const packed = unpackMaterial(new Uint8Array(Buffer.from(fileBody.contents, "base64")));
    if (!packed) {
      return {
        ok: true,
        sequence: row.sequence_number,
        consensus: row.consensus_timestamp ?? "",
        anchor,
        verified: false,
        detail: "The file is not q-vitrn material.",
      };
    }
    const signatureOk = verifyMlDsa65(packed.signature, packed.message, packed.publicKey);
    const intentOk = sha384Hex(packed.message) === anchor.intent;
    const sigOk = commitmentOf(sigsDocument(packed.publicKey, packed.signature)) === anchor.sig;
    const pkOk = commitmentOf(rosterDocument(packed.publicKey)) === anchor.pk;
    const verified = signatureOk && intentOk && sigOk && pkOk;
    return {
      ok: true,
      sequence: row.sequence_number,
      consensus: row.consensus_timestamp ?? "",
      anchor,
      verified,
      detail: verified ? "Signature, public key, and topic commitments match." : "The published material does not match the topic.",
      publicKeyHex: toHex(packed.publicKey),
      signatureHex: toHex(packed.signature),
    };
  } catch {
    return { ok: false, detail: "The mirror node did not answer." };
  }
}

export type DeskStatus = {
  operatorId: string;
  operatorReady: boolean;
  topicId: string;
  tokenId: string;
  network: "testnet";
  balanceHbar: string | null;
  treasuryMicroUsd: string | null;
  messages: { sequence: number; consensus: string; message: string }[];
};

let writeStateCache: { at: number; value: { operatorReady: boolean; balanceHbar: string | null } } | null = null;

/** Just what the hub banner needs: is the operator set, and what is its balance. Cached for 60 s per instance. */
export async function readWriteState(): Promise<{ operatorReady: boolean; balanceHbar: string | null }> {
  const now = Date.now();
  if (writeStateCache && now - writeStateCache.at < 60_000) return writeStateCache.value;
  let balanceHbar: string | null = null;
  try {
    const account = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${process.env.HEDERA_OPERATOR_ID || OPERATOR_ID}?transactions=false`);
    if (account.ok) {
      const body = (await account.json()) as { balance?: { balance?: number } };
      const tiny = body.balance?.balance;
      if (typeof tiny === "number") balanceHbar = (tiny / 1e8).toFixed(4);
    }
  } catch {
    balanceHbar = null;
  }
  const value = { operatorReady: operatorReady(), balanceHbar };
  writeStateCache = { at: now, value };
  return value;
}

export async function readDeskStatus(): Promise<DeskStatus> {
  let balanceHbar: string | null = null;
  let treasuryMicroUsd: string | null = null;
  let messages: DeskStatus["messages"] = [];
  try {
    const account = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${OPERATOR_ID}`);
    if (account.ok) {
      const body = (await account.json()) as { balance?: { balance?: number } };
      const tiny = body.balance?.balance;
      if (typeof tiny === "number") balanceHbar = (tiny / 1e8).toFixed(4);
    }
  } catch {
    balanceHbar = null;
  }
  try {
    const tokens = await fetch(
      `https://testnet.mirrornode.hedera.com/api/v1/accounts/${OPERATOR_ID}/tokens?token.id=${TOKEN_ID}&limit=1`,
    );
    if (tokens.ok) {
      const body = (await tokens.json()) as { tokens?: { balance: number }[] };
      const balance = body.tokens?.[0]?.balance;
      if (typeof balance === "number") treasuryMicroUsd = String(balance);
    }
  } catch {
    treasuryMicroUsd = null;
  }
  try {
    const topic = await fetch(
      `https://testnet.mirrornode.hedera.com/api/v1/topics/${TOPIC_ID}/messages?limit=6&order=desc`,
    );
    if (topic.ok) {
      const body = (await topic.json()) as {
        messages?: { sequence_number: number; consensus_timestamp: string; message: string }[];
      };
      messages = (body.messages ?? []).map((row) => ({
        sequence: row.sequence_number,
        consensus: row.consensus_timestamp,
        message: Buffer.from(row.message, "base64").toString("utf8"),
      }));
    }
  } catch {
    messages = [];
  }
  return {
    operatorId: OPERATOR_ID,
    operatorReady: operatorReady(),
    topicId: TOPIC_ID,
    tokenId: TOKEN_ID,
    network: "testnet",
    balanceHbar,
    treasuryMicroUsd,
    messages,
  };
}

export type SealHit = {
  sequence: number;
  consensus: string;
  tool: string;
  circ: string;
  payee: string;
  gross: number;
  matched: "payload" | "intent";
};

type MirrorMessage = { sequence_number: number; consensus_timestamp: string; message: string };

function parseAnchor(text: string, digest: string): SealHit | null {
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  const payload = typeof body.payload === "string" ? body.payload : "";
  const intent = typeof body.intent === "string" ? body.intent : "";
  const matched = payload === digest ? "payload" : intent === digest ? "intent" : null;
  if (!matched) return null;
  return {
    sequence: 0,
    consensus: "",
    tool: typeof body.tool === "string" ? body.tool : "",
    circ: typeof body.circ === "string" ? body.circ : "",
    payee: typeof body.payee === "string" ? body.payee : "",
    gross: typeof body.gross === "number" ? body.gross : 0,
    matched,
  };
}

async function readMirrorMessage(url: string): Promise<MirrorMessage | null> {
  const response = await fetch(url);
  if (!response.ok) return null;
  const body = (await response.json()) as MirrorMessage & { messages?: MirrorMessage[] };
  if (typeof body.sequence_number === "number" && typeof body.message === "string") return body;
  return null;
}

export type TimelineRow = {
  sequence: number;
  consensus: string;
  tool: string;
  circ: string;
  payee: string;
  gross: number;
  payload: string;
};

export async function listSeals(payee: string): Promise<{ ok: true; rows: TimelineRow[] } | { ok: false; detail: string }> {
  if (!/^0\.0\.[1-9][0-9]{0,9}$/.test(payee)) {
    return { ok: false, detail: "Account id looks like 0.0.123." };
  }
  try {
    const list = await fetch(
      `https://testnet.mirrornode.hedera.com/api/v1/topics/${TOPIC_ID}/messages?limit=25&order=desc`,
    );
    if (!list.ok) return { ok: false, detail: "The topic could not be read." };
    const body = (await list.json()) as { messages?: MirrorMessage[] };
    const rows: TimelineRow[] = [];
    for (const row of body.messages ?? []) {
      const text = Buffer.from(row.message, "base64").toString("utf8");
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (parsed.payee !== payee) continue;
      rows.push({
        sequence: row.sequence_number,
        consensus: row.consensus_timestamp,
        tool: typeof parsed.tool === "string" ? parsed.tool : "",
        circ: typeof parsed.circ === "string" ? parsed.circ : "",
        payee,
        gross: typeof parsed.gross === "number" ? parsed.gross : 0,
        payload: typeof parsed.payload === "string" ? parsed.payload : "",
      });
    }
    return { ok: true, rows };
  } catch {
    return { ok: false, detail: "The mirror node did not answer." };
  }
}

/**
 * Evidence desk read (P0 item 1): the anchor at one sequence, as the fields the desk compares
 * (payload, intent, pk, writer, desk-writer trust). Read-only mirror GET; no digest filter, so the
 * desk can tell "different hash at this sequence" apart from "not shown yet".
 */
export async function readHubAnchor(
  sequenceRaw: string,
): Promise<{ ok: true; hits: NonNullable<ReturnType<typeof hubAnchorFromRow>>[] } | { ok: false; detail: string }> {
  const sequence = sequenceRaw.trim();
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Sequence must be a positive whole number." };
  try {
    const response = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/topics/${TOPIC_ID}/messages/${sequence}`);
    if (response.status === 404) return { ok: true, hits: [] };
    if (!response.ok) return { ok: false, detail: "The mirror node did not answer." };
    const hit = hubAnchorFromRow(await response.json());
    return { ok: true, hits: hit ? [hit] : [] };
  } catch {
    return { ok: false, detail: "The mirror node did not answer." };
  }
}

export async function findSeal(
  digest: string,
  sequenceRaw: string,
): Promise<{ ok: true; hits: SealHit[]; scanned: number } | { ok: false; detail: string }> {
  if (!/^[0-9a-f]{96}$/.test(digest)) {
    return { ok: false, detail: "The digest must be lowercase SHA-384 hex." };
  }
  let sequence: number | null = null;
  if (sequenceRaw.trim()) {
    if (!/^[1-9][0-9]{0,9}$/.test(sequenceRaw.trim())) {
      return { ok: false, detail: "Sequence must be a positive whole number." };
    }
    sequence = Number(sequenceRaw.trim());
  }
  const hits: SealHit[] = [];
  const seen = new Set<number>();
  let scanned = 0;
  const take = (row: MirrorMessage) => {
    if (seen.has(row.sequence_number)) return;
    seen.add(row.sequence_number);
    scanned += 1;
    const text = Buffer.from(row.message, "base64").toString("utf8");
    const hit = parseAnchor(text, digest);
    if (!hit) return;
    hit.sequence = row.sequence_number;
    hit.consensus = row.consensus_timestamp;
    hits.push(hit);
  };
  try {
    if (sequence !== null) {
      const one = await readMirrorMessage(
        `https://testnet.mirrornode.hedera.com/api/v1/topics/${TOPIC_ID}/messages/${sequence}`,
      );
      if (one) take(one);
    }
    const list = await fetch(
      `https://testnet.mirrornode.hedera.com/api/v1/topics/${TOPIC_ID}/messages?limit=25&order=desc`,
    );
    if (list.ok) {
      const body = (await list.json()) as { messages?: MirrorMessage[] };
      for (const row of body.messages ?? []) take(row);
    }
  } catch {
    return { ok: false, detail: "The mirror node did not answer." };
  }
  return { ok: true, hits, scanned };
}
