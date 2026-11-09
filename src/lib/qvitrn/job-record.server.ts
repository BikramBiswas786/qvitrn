import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { OPERATOR_ID, TOKEN_ID, TOPIC_ID, ML_DSA_65 } from "./constants";
import { FAUCET_ID } from "./onboard-core.mjs";
import { fromHex, toHex } from "./bytes";
import { generateMlDsa65, signMlDsa65 } from "./mldsa";
import { JOB_SCHEMA, canonicalJobBytes, type Job } from "./job";
import {
  AI_JOB_SCHEMA,
  JOB_RECEIPT_PRICE_QVUSD,
  JOB_RECEIPT_PURPOSE,
  JOB_RECEIPT_TOOL,
  aiJobPayloadSha384,
  canonicalAiJobJson,
  parseRecordJobInput,
  type RecordJobInput,
} from "./job-payload";
import { prepareJob } from "./prepare";
import { submitJob, readVerified, operatorReady } from "./ledger.server";

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;
const DIGEST = /^[0-9a-f]{96}$/;
const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

function nonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return toHex(bytes);
}

/** Desk ML-DSA key: env seed if present, otherwise ephemeral for this call. Never persists user secrets. */
export function deskMlDsaKeys(): {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
  ephemeral: boolean;
} {
  const raw = (process.env.QVITRN_DESK_MLDSA_SEED ?? "").replace(/^0x/, "").trim();
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    const seed = fromHex(raw);
    const keys = ml_dsa65.keygen(seed);
    if (keys.publicKey.length !== ML_DSA_65.publicKeyBytes || keys.secretKey.length !== ML_DSA_65.secretKeyBytes) {
      throw new Error("Desk ML-DSA key lengths are wrong.");
    }
    return { publicKey: keys.publicKey, secretKey: keys.secretKey, ephemeral: false };
  }
  const generated = generateMlDsa65();
  return { publicKey: generated.publicKey, secretKey: generated.secretKey, ephemeral: true };
}

function buildJob(input: {
  payloadSha384: string;
  payeeAccountId: string;
}): Job {
  return {
    schema: JOB_SCHEMA,
    tool: JOB_RECEIPT_TOOL,
    payeeAccountId: input.payeeAccountId,
    computeUnits: 0,
    rateMicroUsd: 0,
    purpose: JOB_RECEIPT_PURPOSE,
    nonce: nonce(),
    payloadSha384: input.payloadSha384,
  };
}

export type RecordJobResult =
  | {
      ok: true;
      status: "anchored" | "prepared";
      sequence: string | null;
      topicId: string;
      transactionId?: string;
      jobHash: string;
      payloadSha384: string;
      aiJob: string;
      paid: false;
      priceQvusd: number;
      tool: string;
      purpose: string;
      payeeAccountId: string;
      ephemeralDeskKey: boolean;
      verifyCommand: string;
      detail: string;
    }
  | { ok: false; detail: string };

/** Job receipts are paid to PQFaucet2 (not the operator). Older jobs paid the operator and still verify. */
const JOB_PAYEE_ID = FAUCET_ID;
const JOB_PAYEES = [FAUCET_ID, OPERATOR_ID];

export async function recordJob(input: RecordJobInput): Promise<RecordJobResult> {
  const parsed = parseRecordJobInput(input);
  if (!parsed.ok) return parsed;
  const payloadSha384 = aiJobPayloadSha384(parsed.fields);
  const aiJob = canonicalAiJobJson(parsed.fields);
  const payee = parsed.payerAccountId ?? OPERATOR_ID;
  const job = buildJob({ payloadSha384, payeeAccountId: payee });
  const keys = deskMlDsaKeys();
  const message = canonicalJobBytes(job);
  const signature = signMlDsa65(message, keys.secretKey);
  const prepared = prepareJob({
    job,
    publicKeyHex: toHex(keys.publicKey),
    signatureHex: toHex(signature),
  });
  if (!prepared.ok) return { ok: false, detail: prepared.detail };
  const jobHash = prepared.prepared.intentHash;
  const published = await submitJob({
    job,
    publicKeyHex: toHex(keys.publicKey),
    signatureHex: toHex(signature),
    deskKey: true,
  });
  if (published.status === "rejected" || published.status === "submit_failed") {
    return { ok: false, detail: published.detail };
  }
  if (published.status === "prepared") {
    return {
      ok: true,
      status: "prepared",
      sequence: null,
      topicId: TOPIC_ID,
      jobHash,
      payloadSha384,
      aiJob,
      paid: false,
      priceQvusd: JOB_RECEIPT_PRICE_QVUSD,
      tool: JOB_RECEIPT_TOOL,
      purpose: JOB_RECEIPT_PURPOSE,
      payeeAccountId: payee,
      ephemeralDeskKey: keys.ephemeral,
      verifyCommand: `node scripts/verify.mjs job <sequence>`,
      detail: "Operator key is unset. Job was checked but not written to the topic.",
    };
  }
  const sequence = published.sequence;
  return {
    ok: true,
    status: "anchored",
    sequence,
    topicId: TOPIC_ID,
    transactionId: published.transactionId,
    jobHash,
    payloadSha384,
    aiJob,
    paid: false,
    priceQvusd: JOB_RECEIPT_PRICE_QVUSD,
    tool: JOB_RECEIPT_TOOL,
    purpose: JOB_RECEIPT_PURPOSE,
    payeeAccountId: payee,
    ephemeralDeskKey: keys.ephemeral,
    verifyCommand: sequence
      ? `node scripts/verify.mjs job ${sequence}`
      : `node scripts/verify.mjs job <sequence>`,
    detail:
      "Recorded. Desk signed with ML-DSA-65; only the SHA-384 commitment is on the topic. Labelled unpaid until a non-desk key pays 1 QVUSD with this job hash in the memo.",
  };
}

export type JobPaymentPrepare =
  | {
      ok: true;
      transactionHex: string;
      from: string;
      to: string;
      amount: number;
      tokenId: string;
      memo: string;
      jobHash: string;
      sequence: string | null;
      detail: string;
    }
  | { ok: false; detail: string };

/** Prepare an UNSIGNED 1 QVUSD transfer from payer → operator treasury. Memo is the job hash. */
export async function prepareJobPayment(input: {
  from: string;
  jobHash?: string;
  sequence?: string;
}): Promise<JobPaymentPrepare> {
  if (!ACCOUNT.test(input.from)) return { ok: false, detail: "Account id looks like 0.0.123." };
  if (input.from === OPERATOR_ID) {
    return { ok: false, detail: "The operator does not sign a user job payment on this route." };
  }
  let jobHash = typeof input.jobHash === "string" ? input.jobHash.replace(/^0x/, "").toLowerCase() : "";
  let sequence: string | null = typeof input.sequence === "string" && input.sequence ? input.sequence : null;
  if (!jobHash && sequence) {
    const got = await getJob(sequence);
    if (!got.ok) return { ok: false, detail: got.detail };
    jobHash = got.jobHash;
  }
  if (!DIGEST.test(jobHash)) {
    return { ok: false, detail: "Need a lowercase SHA-384 job hash (intent), or a sequence that holds one." };
  }
  if (jobHash.length > 100) {
    return { ok: false, detail: "Memo would exceed Hedera's 100-byte limit." };
  }
  const sdk = await import("@hiero-ledger/sdk");
  const client = sdk.Client.forTestnet();
  try {
    const tx = new sdk.TransferTransaction()
      .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(input.from), -JOB_RECEIPT_PRICE_QVUSD)
      .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(JOB_PAYEE_ID), JOB_RECEIPT_PRICE_QVUSD)
      .setTransactionMemo(jobHash)
      .setTransactionId(sdk.TransactionId.generate(sdk.AccountId.fromString(input.from)))
      .setMaxTransactionFee(new sdk.Hbar(2));
    await tx.freezeWith(client);
    return {
      ok: true,
      transactionHex: Buffer.from(tx.toBytes()).toString("hex"),
      from: input.from,
      to: JOB_PAYEE_ID,
      amount: JOB_RECEIPT_PRICE_QVUSD,
      tokenId: TOKEN_ID,
      memo: jobHash,
      jobHash,
      sequence,
      detail:
        "Sign these bytes in the wallet that holds the payer key. This route does not have that key. Memo is the job hash.",
    };
  } catch {
    return { ok: false, detail: "The job payment could not be frozen." };
  } finally {
    client.close();
  }
}

type TokenLeg = {
  tokenId?: { toString(): string };
  accountId?: { toString(): string };
  amount?: { toNumber?: () => number } | number;
};

function legAmount(amount: TokenLeg["amount"]): number | null {
  if (typeof amount === "number") return amount;
  if (amount && typeof amount.toNumber === "function") return amount.toNumber();
  return null;
}

export async function submitJobPayment(transactionHex: string): Promise<
  | { ok: true; transactionId: string; status: string; memo: string | null }
  | { ok: false; detail: string }
> {
  if (!/^[0-9a-fA-F]+$/.test(transactionHex) || transactionHex.length < 64 || transactionHex.length > 20000) {
    return { ok: false, detail: "The transaction hex is not usable." };
  }
  const sdk = await import("@hiero-ledger/sdk");
  let tx: InstanceType<typeof sdk.Transaction>;
  try {
    tx = sdk.Transaction.fromBytes(Buffer.from(transactionHex, "hex"));
  } catch {
    return { ok: false, detail: "Those bytes are not a Hedera transaction." };
  }
  const legs = (tx as { _tokenTransfers?: TokenLeg[] })._tokenTransfers ?? [];
  if (legs.length !== 2) return { ok: false, detail: "The transaction is not a two-sided token transfer." };
  const amounts = legs.map((leg) => ({
    token: leg.tokenId?.toString() ?? "",
    account: leg.accountId?.toString() ?? "",
    amount: legAmount(leg.amount),
  }));
  if (amounts.some((leg) => leg.token !== TOKEN_ID || leg.amount === null || !ACCOUNT.test(leg.account))) {
    return { ok: false, detail: "Only QVUSD can move on this route." };
  }
  const debit = amounts.find((leg) => (leg.amount ?? 0) < 0);
  const credit = amounts.find((leg) => (leg.amount ?? 0) > 0);
  if (!debit || !credit || debit.amount === null || credit.amount === null || debit.amount + credit.amount !== 0) {
    return { ok: false, detail: "The two legs do not balance." };
  }
  if (Math.abs(debit.amount) !== JOB_RECEIPT_PRICE_QVUSD) {
    return { ok: false, detail: `Job receipt price is ${JOB_RECEIPT_PRICE_QVUSD} QVUSD.` };
  }
  if (!JOB_PAYEES.includes(credit.account)) {
    return { ok: false, detail: `Payment must go to PQFaucet2 ${JOB_PAYEE_ID} (or, for older jobs, the operator).` };
  }
  const payer = tx.transactionId?.accountId?.toString() ?? "";
  if (payer !== debit.account) return { ok: false, detail: "The payer is not the account sending the token." };
  if (payer === OPERATOR_ID) return { ok: false, detail: "The operator does not sign a user job payment on this route." };
  const memo = typeof (tx as { transactionMemo?: string }).transactionMemo === "string"
    ? (tx as { transactionMemo: string }).transactionMemo
    : null;
  if (!memo || !DIGEST.test(memo)) {
    return { ok: false, detail: "Memo must be the lowercase SHA-384 job hash." };
  }
  const client = sdk.Client.forTestnet();
  try {
    const submitted = await tx.execute(client);
    const receipt = await submitted.getReceipt(client);
    const status = receipt.status.toString();
    if (status !== "SUCCESS") return { ok: false, detail: status };
    return { ok: true, transactionId: submitted.transactionId.toString(), status, memo };
  } catch (err) {
    const message = err instanceof Error ? err.message : "The network rejected the transaction.";
    return { ok: false, detail: message.slice(0, 280) };
  } finally {
    client.close();
  }
}

export type PaidHit = {
  paid: true;
  transactionId: string;
  payer: string;
  consensus: string;
  amount: number;
  memo: string;
} | {
  paid: false;
  detail: string;
};

/** A job is paid only when the mirror shows 1 QVUSD to the operator from a non-desk key with this job hash as memo. */
export async function findJobPayment(jobHash: string): Promise<PaidHit> {
  if (!DIGEST.test(jobHash)) return { paid: false, detail: "Job hash is not SHA-384 hex." };
  try {
    for (const payee of JOB_PAYEES) {
    const url = `${MIRROR}/transactions?account.id=${payee}&transactiontype=CRYPTOTRANSFER&limit=25&order=desc`;
    const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "qvitrn-job/1" } });
    if (!response.ok) return { paid: false, detail: "The mirror could not list transfers." };
    const body = (await response.json()) as {
      transactions?: {
        transaction_id: string;
        result: string;
        memo_base64?: string;
        consensus_timestamp: string;
        token_transfers?: { token_id: string; account: string; amount: number }[];
      }[];
    };
    for (const tx of body.transactions ?? []) {
      if (tx.result !== "SUCCESS") continue;
      let memo = "";
      if (typeof tx.memo_base64 === "string" && tx.memo_base64.length > 0) {
        try {
          memo = Buffer.from(tx.memo_base64, "base64").toString("utf8");
        } catch {
          continue;
        }
      }
      if (memo !== jobHash) continue;
      const credit = (tx.token_transfers ?? []).find(
        (t) => t.token_id === TOKEN_ID && t.account === payee && t.amount === JOB_RECEIPT_PRICE_QVUSD,
      );
      const debit = (tx.token_transfers ?? []).find(
        (t) => t.token_id === TOKEN_ID && t.amount === -JOB_RECEIPT_PRICE_QVUSD && t.account !== OPERATOR_ID && t.account !== payee,
      );
      if (!credit || !debit) continue;
      const payer = String(tx.transaction_id).split("-")[0] ?? "";
      if (!ACCOUNT.test(payer) || payer === OPERATOR_ID) continue;
      if (payer !== debit.account) continue;
      return {
        paid: true,
        transactionId: tx.transaction_id,
        payer,
        consensus: tx.consensus_timestamp,
        amount: JOB_RECEIPT_PRICE_QVUSD,
        memo,
      };
    }
    }
    return { paid: false, detail: "No matching 1 QVUSD payment from a non-desk key is on the mirror yet." };
  } catch {
    return { paid: false, detail: "The mirror node did not answer." };
  }
}

export type GetJobResult =
  | {
      ok: true;
      sequence: number;
      consensus: string;
      jobHash: string;
      payloadSha384: string | null;
      tool: string | null;
      purpose: string | null;
      payee: string | null;
      verified: boolean | null;
      paid: boolean;
      payment: PaidHit;
      aiJobSchema: typeof AI_JOB_SCHEMA;
      priceQvusd: number;
      verifyCommand: string;
      detail: string;
      publicKeyHex?: string;
      signatureHex?: string;
    }
  | { ok: false; detail: string };

export async function getJob(sequence: string): Promise<GetJobResult> {
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Sequence must be a topic number." };
  const verified = await readVerified(sequence);
  if (!verified.ok) return verified;
  const anchor = verified.anchor as {
    v?: string;
    intent?: string;
    payload?: string;
    tool?: string;
    circ?: string;
    payee?: string;
    purpose?: string;
  };
  if (typeof anchor.intent !== "string" || !DIGEST.test(anchor.intent)) {
    return { ok: false, detail: "That sequence has no job hash (intent)." };
  }
  if (anchor.tool !== JOB_RECEIPT_TOOL && anchor.circ !== "job") {
    // Still allow reading if intent present, but flag it.
  }
  const payment = await findJobPayment(anchor.intent);
  const purpose = anchor.tool === JOB_RECEIPT_TOOL ? JOB_RECEIPT_PURPOSE : null;
  return {
    ok: true,
    sequence: verified.sequence,
    consensus: verified.consensus,
    jobHash: anchor.intent,
    payloadSha384: typeof anchor.payload === "string" ? anchor.payload : null,
    tool: typeof anchor.tool === "string" ? anchor.tool : null,
    purpose,
    payee: typeof anchor.payee === "string" ? anchor.payee : null,
    verified: verified.verified,
    paid: payment.paid === true,
    payment,
    aiJobSchema: AI_JOB_SCHEMA,
    priceQvusd: JOB_RECEIPT_PRICE_QVUSD,
    verifyCommand: `node scripts/verify.mjs job ${verified.sequence}`,
    detail: verified.detail,
    publicKeyHex: verified.publicKeyHex,
    signatureHex: verified.signatureHex,
  };
}

export async function verifyJob(sequence: string): Promise<
  | {
      ok: true;
      verdict: "hit" | "miss";
      sequence: number;
      verified: boolean | null;
      paid: boolean;
      jobHash: string;
      detail: string;
      verifyCommand: string;
    }
  | { ok: false; detail: string }
> {
  const job = await getJob(sequence);
  if (!job.ok) return job;
  const hit = job.verified === true || job.verified === null;
  return {
    ok: true,
    verdict: hit && job.tool === JOB_RECEIPT_TOOL ? "hit" : job.verified === false ? "miss" : "hit",
    sequence: job.sequence,
    verified: job.verified,
    paid: job.paid,
    jobHash: job.jobHash,
    detail: job.paid
      ? `${job.detail} Paid on the mirror.`
      : `${job.detail} Still unpaid (operator-paid topic fee does not count as the job price).`,
    verifyCommand: job.verifyCommand,
  };
}

export { operatorReady, TOPIC_ID, OPERATOR_ID, TOKEN_ID };
