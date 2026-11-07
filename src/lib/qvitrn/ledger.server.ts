import { DEFAULT_PAYEE_ALLOWLIST, OPERATOR_ID, TOKEN_ID, TOPIC_ID } from "./constants";
import { prepareJob, prepareSigned, type Prepared } from "./prepare";
import type { Royalty } from "./royalty";
import { buildMerkle, verifyMerkle } from "./merkle";
import { materialChunks, packMaterial, unpackMaterial } from "./material";
import { commitmentOf, rosterDocument, sigsDocument } from "./anchor";
import { verifyMlDsa65 } from "./mldsa";
import { sha384Hex, sha384Text } from "./hash";
import { toHex, utf8 } from "./bytes";
import { judgeReceipt, receiptCanonical } from "./fault";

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

export function operatorReady(): boolean {
  return Boolean(process.env.HEDERA_OPERATOR_ID && operatorKey());
}

async function writePublicFile(
  sdk: typeof import("@hiero-ledger/sdk"),
  client: SdkClient,
  bytes: Uint8Array,
): Promise<string> {
  const chunks = materialChunks(bytes);
  const created = await new sdk.FileCreateTransaction()
    .setKeys([sdk.PrivateKey.fromStringECDSA(operatorKey()).publicKey])
    .setContents(Buffer.from(chunks[0]))
    .setMaxTransactionFee(new sdk.Hbar(5))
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
      .setMaxTransactionFee(new sdk.Hbar(5))
      .execute(client as never);
    const appendReceipt = await appended.getReceipt(client as never);
    if (appendReceipt.status.toString() !== "SUCCESS") throw new Error(appendReceipt.status.toString());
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
  const key = sdk.PrivateKey.fromStringECDSA(operatorKey());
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
  try {
    const minted = await new sdk.TokenMintTransaction()
      .setTokenId(TOKEN_ID)
      .setAmount(grossMicroUsd)
      .setMaxTransactionFee(new sdk.Hbar(5))
      .execute(client);
    const mintReceipt = await minted.getReceipt(client);
    if (mintReceipt.status.toString() !== "SUCCESS") {
      return { status: "settlement_failed", detail: mintReceipt.status.toString(), tokenId: TOKEN_ID };
    }
    let transferTx: string | null = null;
    if (netMicroUsd > 0) {
      const moved = await new sdk.TransferTransaction()
        .addTokenTransfer(TOKEN_ID, sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID), -netMicroUsd)
        .addTokenTransfer(TOKEN_ID, sdk.AccountId.fromString(payee), netMicroUsd)
        .setMaxTransactionFee(new sdk.Hbar(5))
        .execute(client);
      const transferReceipt = await moved.getReceipt(client);
      if (transferReceipt.status.toString() !== "SUCCESS") {
        return {
          status: "settlement_failed",
          detail: `minted then transfer ${transferReceipt.status.toString()}`,
          tokenId: TOKEN_ID,
        };
      }
      transferTx = moved.transactionId.toString();
    }
    return {
      status: "settled",
      tokenId: TOKEN_ID,
      mintTx: minted.transactionId.toString(),
      transferTx,
      gross: grossMicroUsd,
      fee: feeMicroUsd,
      net: netMicroUsd,
      payee,
    };
  } catch (err) {
    return { status: "settlement_failed", detail: scrub(err), tokenId: TOKEN_ID };
  }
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
  }
  return publish(prepared.prepared);
}

const RESERVE_TINY = 5 * 1e8;
const HOUR_CAP = 60;
const PAYEE_CAP = 30;
const PK_CAP = 3;

function allowlist(): string[] {
  const raw = process.env.HEDERA_PAYEE_ALLOWLIST;
  if (raw === undefined) return [...DEFAULT_PAYEE_ALLOWLIST];
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

async function guardPublish(input: { payee: string; intentHash?: string; pk?: string }): Promise<string | null> {
  const allowed = allowlist();
  if (!allowed.includes(input.payee)) {
    return "That payee is not allowlisted. A new key cannot mint to itself.";
  }
  try {
    const account = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${OPERATOR_ID}`);
    if (!account.ok) return "The operator account could not be read.";
    const accountBody = (await account.json()) as { balance?: { balance?: number } };
    const tiny = accountBody.balance?.balance;
    if (typeof tiny !== "number" || tiny < RESERVE_TINY) {
      return "Operator reserve is held. The desk will not spend the last 5 ℏ.";
    }
    const payeeAccount = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${input.payee}`);
    if (!payeeAccount.ok) return "That account is not on testnet.";
    const topic = await fetch(
      `https://testnet.mirrornode.hedera.com/api/v1/topics/${TOPIC_ID}/messages?limit=100&order=desc`,
    );
    if (!topic.ok) return "The topic could not be read.";
    const topicBody = (await topic.json()) as {
      messages?: { consensus_timestamp: string; message: string }[];
    };
    const hourAgo = Date.now() / 1000 - 3600;
    let recent = 0;
    let same = 0;
    let sameKey = 0;
    for (const row of topicBody.messages ?? []) {
      const seconds = Number(row.consensus_timestamp.split(".")[0]);
      const inHour = Number.isFinite(seconds) && seconds >= hourAgo;
      if (inHour) recent += 1;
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
      if (!inHour) continue;
      if (body.payee === input.payee) same += 1;
      if (input.pk && body.pk === input.pk) sameKey += 1;
    }
    if (recent >= HOUR_CAP) return `The topic already has ${recent} seals this hour. The cap is ${HOUR_CAP}.`;
    if (same >= PAYEE_CAP) return `This account already has ${same} seals this hour. The cap is ${PAYEE_CAP}.`;
    if (input.pk && sameKey >= PK_CAP) return `This signing key already has ${sameKey} seals this hour. The cap is ${PK_CAP}.`;
    return null;
  } catch {
    return "The mirror node did not answer.";
  }
}

async function publish(prepared: Prepared): Promise<AnchorResult> {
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
    pk: preview.pk,
  });
  if (blocked) return { status: "rejected", detail: blocked };

  try {
    const sdk = await import("@hiero-ledger/sdk");
    const { bytesToHex } = await import("@noble/hashes/utils.js");
    const client = sdk.Client.forTestnet();
    client.setOperator(
      sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
      sdk.PrivateKey.fromStringECDSA(operatorKey()),
    );
    try {
      const packed = packMaterial(prepared.message, prepared.publicKey, prepared.signature);
      const fileId = await writePublicFile(sdk, client, packed);
      const anchor = JSON.parse(prepared.anchorJson) as Record<string, unknown>;
      anchor.file = fileId;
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
      sdk.PrivateKey.fromStringECDSA(operatorKey()),
    );
    try {
      const proofBytes = Buffer.from(
        JSON.stringify({ v: "q-vitrn/rollup-file@1", root: tree.root, proofs: tree.ordered }),
      );
      const fileId = await writePublicFile(sdk, client, proofBytes);
      const message = JSON.stringify({
        v: "q-vitrn/rollup@1",
        root: tree.root,
        n: input.leaves.length,
        payee: input.payee,
        file: fileId,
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
    const row = (await response.json()) as { sequence_number?: number; message?: string };
    if (typeof row.message !== "string" || typeof row.sequence_number !== "number") {
      return { ok: false, detail: "The mirror did not return a message." };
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
    const row = (await response.json()) as { sequence_number?: number; consensus_timestamp?: string; message?: string };
    if (typeof row.message !== "string" || typeof row.sequence_number !== "number") {
      return { ok: false, detail: "The mirror did not return a message." };
    }
    const text = Buffer.from(row.message, "base64").toString("utf8");
    let anchor: { v?: string; intent?: string; sig?: string; pk?: string; file?: string };
    try {
      anchor = JSON.parse(text) as { v?: string; intent?: string; sig?: string; pk?: string; file?: string };
    } catch {
      return { ok: false, detail: "That sequence is not JSON." };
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
