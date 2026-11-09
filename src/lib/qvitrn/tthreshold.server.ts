import { OPERATOR_ID, TOKEN_ID, TOPIC_ID } from "./constants";
import {
  TTHRESHOLD_ANCHOR_SCHEMA,
  TTHRESHOLD_HONESTY,
  TTHRESHOLD_ROUND_SCHEMA,
  policyIdOf,
  releaseHashOf,
  validatePolicyInput,
  validateReleaseInput,
  verifyThresholdSignature,
  type RoundTranscripts,
  type TthresholdPolicy,
} from "./tthreshold";

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;
const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

function operatorKeyHex(): string {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

function operatorReady(): boolean {
  return Boolean(operatorKeyHex());
}

type SdkClient = {
  close(): void;
  setOperator(...args: unknown[]): unknown;
  setDefaultMaxTransactionFee(...args: unknown[]): unknown;
};

async function withOperatorClient<T>(
  fn: (sdk: typeof import("@hiero-ledger/sdk"), client: SdkClient) => Promise<T>,
): Promise<T> {
  const sdk = await import("@hiero-ledger/sdk");
  const client = sdk.Client.forTestnet() as unknown as SdkClient;
  client.setOperator(
    sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
    sdk.PrivateKey.fromStringECDSA(operatorKeyHex()),
  );
  client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
  try {
    return await fn(sdk, client);
  } finally {
    client.close();
  }
}

export function registerTthresholdPolicy(input: {
  t: number;
  n: number;
  pkHex: string;
  partyIds: string[];
  level?: number;
}): { ok: true; policy: TthresholdPolicy; policyId: string; honesty: string } | { ok: false; detail: string } {
  const check = validatePolicyInput({ ...input, level: input.level ?? 65 });
  if (!check.ok) return check;
  return {
    ok: true,
    policy: check.policy,
    policyId: check.policyId,
    honesty: TTHRESHOLD_HONESTY,
  };
}

/** Desk/relayer: anchor a public round digest. Never accepts share material. */
export async function anchorTthresholdRound(input: {
  policyId: string;
  sessionId: string;
  round: 1 | 2 | 3;
  roundHash: string;
}): Promise<
  | { ok: true; topicSequence: string; topicTx: string; detail: string }
  | { ok: false; detail: string }
> {
  if (!/^[0-9a-f]{96}$/.test(input.policyId)) return { ok: false, detail: "policyId must be SHA-384 hex." };
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(input.sessionId)) {
    return { ok: false, detail: "sessionId is 4–64 letters, digits, _ or -." };
  }
  if (![1, 2, 3].includes(input.round)) return { ok: false, detail: "round must be 1, 2, or 3." };
  if (!/^[0-9a-f]{96}$/.test(input.roundHash)) return { ok: false, detail: "roundHash must be SHA-384 hex." };
  if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded." };

  try {
    return await withOperatorClient(async (sdk, client) => {
      const note = {
        v: TTHRESHOLD_ROUND_SCHEMA,
        policyId: input.policyId,
        sessionId: input.sessionId,
        round: input.round,
        roundHash: input.roundHash,
        honesty: "relayer-round-digest-only",
      };
      const message = JSON.stringify(note);
      if (Buffer.byteLength(message) > 1024) throw new Error("Round note exceeds HCS 1024-byte limit.");
      const topicSubmit = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(message)
        .execute(client as never);
      const topicReceipt = await topicSubmit.getReceipt(client as never);
      if (topicReceipt.status.toString() !== "SUCCESS") {
        throw new Error(`Topic submit failed: ${topicReceipt.status.toString()}`);
      }
      return {
        ok: true as const,
        topicSequence: topicReceipt.topicSequenceNumber ? topicReceipt.topicSequenceNumber.toString() : "",
        topicTx: topicSubmit.transactionId.toString(),
        detail: `Round ${input.round} digest anchored. Desk never saw key shares.`,
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

export async function releaseTthreshold(input: {
  policy: TthresholdPolicy;
  cageId: string;
  beneficiary: string;
  amount: number;
  nonce: string;
  signatureHex: string;
  active: number[];
  rounds: RoundTranscripts;
  sessionId?: string;
  schedule?: boolean;
}): Promise<
  | {
      ok: true;
      policyId: string;
      cageId: string;
      beneficiary: string;
      amount: number;
      releaseHash: string;
      roundsRoot: string;
      topicSequence: string | null;
      topicTx: string | null;
      scheduleId: string | null;
      scheduleTx: string | null;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  const policyCheck = validatePolicyInput({
    t: input.policy.t,
    n: input.policy.n,
    pkHex: input.policy.pkHex,
    partyIds: input.policy.partyIds,
    tokenId: input.policy.tokenId,
    level: input.policy.level ?? 65,
  });
  if (!policyCheck.ok) return policyCheck;
  const releaseCheck = validateReleaseInput({
    policyId: policyCheck.policyId,
    cageId: input.cageId,
    beneficiary: input.beneficiary,
    amount: input.amount,
    tokenId: policyCheck.policy.tokenId,
    nonce: input.nonce,
  });
  if (!releaseCheck.ok) return releaseCheck;

  const verified = verifyThresholdSignature({
    policy: policyCheck.policy,
    release: releaseCheck.release,
    signatureHex: input.signatureHex,
    active: input.active,
    rounds: input.rounds,
  });
  if (!verified.ok) return verified;

  let topicSequence: string | null = null;
  let topicTx: string | null = null;
  let scheduleId: string | null = null;
  let scheduleTx: string | null = null;

  if (input.schedule) {
    if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded; cannot schedule." };
    try {
      await withOperatorClient(async (sdk, client) => {
        const anchor = {
          v: TTHRESHOLD_ANCHOR_SCHEMA,
          policyId: policyCheck.policyId,
          cageId: input.cageId,
          beneficiary: input.beneficiary,
          amount: input.amount,
          nonce: input.nonce,
          releaseHash: verified.releaseHash,
          roundsRoot: verified.roundsRoot,
          round1Hash: input.rounds.round1Hash,
          round2Hash: input.rounds.round2Hash,
          round3Hash: input.rounds.round3Hash,
          active: input.active,
          t: policyCheck.policy.t,
          n: policyCheck.policy.n,
          scheme: policyCheck.policy.scheme,
          sessionId: input.sessionId ?? null,
          honesty: `threshold-ml-dsa-${policyCheck.policy.level}-mithril`,
        };
        const message = JSON.stringify(anchor);
        if (Buffer.byteLength(message) > 1024) {
          // Drop per-round hashes if needed to fit; keep root.
          const slim = {
            v: TTHRESHOLD_ANCHOR_SCHEMA,
            policyId: policyCheck.policyId,
            cageId: input.cageId,
            beneficiary: input.beneficiary,
            amount: input.amount,
            nonce: input.nonce,
            releaseHash: verified.releaseHash,
            roundsRoot: verified.roundsRoot,
            active: input.active,
            t: policyCheck.policy.t,
            n: policyCheck.policy.n,
            scheme: policyCheck.policy.scheme,
            honesty: `threshold-ml-dsa-${policyCheck.policy.level}-mithril`,
          };
          const slimMsg = JSON.stringify(slim);
          if (Buffer.byteLength(slimMsg) > 1024) throw new Error("Anchor exceeds HCS 1024-byte limit.");
          const topicSubmit = await new sdk.TopicMessageSubmitTransaction()
            .setTopicId(TOPIC_ID)
            .setMessage(slimMsg)
            .execute(client as never);
          const topicReceipt = await topicSubmit.getReceipt(client as never);
          if (topicReceipt.status.toString() !== "SUCCESS") {
            throw new Error(`Topic submit failed: ${topicReceipt.status.toString()}`);
          }
          topicTx = topicSubmit.transactionId.toString();
          topicSequence = topicReceipt.topicSequenceNumber ? topicReceipt.topicSequenceNumber.toString() : null;
        } else {
          const topicSubmit = await new sdk.TopicMessageSubmitTransaction()
            .setTopicId(TOPIC_ID)
            .setMessage(message)
            .execute(client as never);
          const topicReceipt = await topicSubmit.getReceipt(client as never);
          if (topicReceipt.status.toString() !== "SUCCESS") {
            throw new Error(`Topic submit failed: ${topicReceipt.status.toString()}`);
          }
          topicTx = topicSubmit.transactionId.toString();
          topicSequence = topicReceipt.topicSequenceNumber ? topicReceipt.topicSequenceNumber.toString() : null;
        }

        const releaseTx = new sdk.TransferTransaction()
          .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(input.cageId), -input.amount)
          .addTokenTransfer(
            sdk.TokenId.fromString(TOKEN_ID),
            sdk.AccountId.fromString(input.beneficiary),
            input.amount,
          )
          .setTransactionMemo(`qvthresh:${input.nonce}`.slice(0, 100));
        const scheduled = await new sdk.ScheduleCreateTransaction()
          .setScheduledTransaction(releaseTx)
          .execute(client as never);
        const schReceipt = await scheduled.getReceipt(client as never);
        if (schReceipt.status.toString() !== "SUCCESS" || !schReceipt.scheduleId) {
          throw new Error(`ScheduleCreate failed: ${schReceipt.status.toString()}`);
        }
        scheduleId = schReceipt.scheduleId.toString();
        scheduleTx = scheduled.transactionId.toString();
      });
    } catch (err) {
      return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
    }
  }

  return {
    ok: true,
    policyId: policyCheck.policyId,
    cageId: input.cageId,
    beneficiary: input.beneficiary,
    amount: input.amount,
    releaseHash: verified.releaseHash,
    roundsRoot: verified.roundsRoot,
    topicSequence,
    topicTx,
    scheduleId,
    scheduleTx,
    honesty: TTHRESHOLD_HONESTY,
    detail: input.schedule
      ? `Threshold ML-DSA-${policyCheck.policy.level ?? 65} verified, rounds root on topic, ScheduleCreate submitted. Outside ECDSA must ScheduleSign.`
      : `Threshold ML-DSA-${policyCheck.policy.level ?? 65} verified. Pass schedule:true to anchor and ScheduleCreate.`,
  };
}

export async function openTthresholdCageWithOutsideKey(input: {
  outsideEcdsaPrivateKeyHex: string;
  beneficiary: string;
  amount: number;
}): Promise<
  | {
      ok: true;
      cageId: string;
      createTx: string;
      associateTx: string;
      fundTx: string;
      amount: number;
      beneficiary: string;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded." };
  if (process.env.TTHRESHOLD_ALLOW_OUTSIDE_KEY !== "1") {
    return {
      ok: false,
      detail: "Refusing outside private key on the server unless TTHRESHOLD_ALLOW_OUTSIDE_KEY=1 (desk test only).",
    };
  }
  if (!ACCOUNT.test(input.beneficiary)) return { ok: false, detail: "beneficiary looks like 0.0.123." };
  if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 2) {
    return { ok: false, detail: "amount is 1 to 2 QVUSD (testnet prices stay at 1 or 2)." };
  }
  const outsideHex = input.outsideEcdsaPrivateKeyHex.replace(/^0x/, "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(outsideHex)) {
    return { ok: false, detail: "outsideEcdsaPrivateKeyHex must be 32-byte secp256k1 hex." };
  }
  try {
    return await withOperatorClient(async (sdk, client) => {
      const operatorKey = sdk.PrivateKey.fromStringECDSA(operatorKeyHex());
      const outsideKey = sdk.PrivateKey.fromStringECDSA(outsideHex);
      const threshold = new sdk.KeyList([operatorKey.publicKey, outsideKey.publicKey], 2);
      const created = await new sdk.AccountCreateTransaction()
        .setKeyWithoutAlias(threshold)
        .setInitialBalance(new sdk.Hbar(1))
        .execute(client as never);
      const createReceipt = await created.getReceipt(client as never);
      if (createReceipt.status.toString() !== "SUCCESS" || !createReceipt.accountId) {
        return { ok: false, detail: `Cage create failed: ${createReceipt.status.toString()}` };
      }
      const cageId = createReceipt.accountId.toString();
      const assoc = await new sdk.TokenAssociateTransaction()
        .setAccountId(sdk.AccountId.fromString(cageId))
        .setTokenIds([sdk.TokenId.fromString(TOKEN_ID)])
        .freezeWith(client as never);
      await assoc.sign(operatorKey);
      await assoc.sign(outsideKey);
      const assocExec = await assoc.execute(client as never);
      const assocReceipt = await assocExec.getReceipt(client as never);
      if (assocReceipt.status.toString() !== "SUCCESS") {
        return { ok: false, detail: `Associate failed: ${assocReceipt.status.toString()}` };
      }
      const fund = await new sdk.TransferTransaction()
        .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(OPERATOR_ID), -input.amount)
        .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(cageId), input.amount)
        .execute(client as never);
      const fundReceipt = await fund.getReceipt(client as never);
      if (fundReceipt.status.toString() !== "SUCCESS") {
        return { ok: false, detail: `Fund failed: ${fundReceipt.status.toString()}` };
      }
      return {
        ok: true,
        cageId,
        createTx: created.transactionId.toString(),
        associateTx: assocExec.transactionId.toString(),
        fundTx: fund.transactionId.toString(),
        amount: input.amount,
        beneficiary: input.beneficiary,
        honesty: TTHRESHOLD_HONESTY,
        detail: "Cage opened. Release requires a verified threshold ML-DSA-44 signature before ScheduleCreate.",
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

export async function verifyTthresholdAnchor(sequence: string): Promise<
  | {
      ok: true;
      sequence: number;
      policyId: string;
      releaseHash: string;
      roundsRoot: string;
      cageId: string;
      beneficiary: string;
      amount: number;
      scheme: string;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Sequence must be a topic number." };
  try {
    const response = await fetch(`${MIRROR}/topics/${TOPIC_ID}/messages/${sequence}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn-tthreshold/1" },
    });
    if (!response.ok) return { ok: false, detail: `Mirror HTTP ${response.status}` };
    const row = (await response.json()) as { sequence_number: number; message: string };
    const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as Record<string, unknown>;
    if (note.v !== TTHRESHOLD_ANCHOR_SCHEMA && note.v !== TTHRESHOLD_ROUND_SCHEMA) {
      return { ok: false, detail: "Not a tthreshold anchor or round note." };
    }
    return {
      ok: true,
      sequence: row.sequence_number,
      policyId: String(note.policyId ?? ""),
      releaseHash: String(note.releaseHash ?? note.roundHash ?? ""),
      roundsRoot: String(note.roundsRoot ?? ""),
      cageId: String(note.cageId ?? ""),
      beneficiary: String(note.beneficiary ?? ""),
      amount: Number(note.amount ?? 0),
      scheme: String(note.scheme ?? "threshold-ml-dsa-44"),
      honesty: String(note.honesty ?? ""),
      detail:
        note.v === TTHRESHOLD_ROUND_SCHEMA
          ? "Tthreshold round digest on the mirror."
          : "Tthreshold release anchor on the mirror.",
    };
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }
}

export { policyIdOf, releaseHashOf };
