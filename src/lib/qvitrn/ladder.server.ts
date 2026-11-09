import { OPERATOR_ID, TOKEN_ID, TOPIC_ID } from "./constants";
import {
  LADDER_ANCHOR_SCHEMA,
  LADDER_HONESTY,
  chooseRung,
  paymentHashOf,
  validatePaymentInput,
  validatePolicyInput,
  verifyLadderPayment,
  type LadderPolicy,
  type LadderRung,
  type RoundTranscripts,
} from "./ladder";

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

export function registerLadderPolicy(input: {
  thresholdAmount?: number;
  pk44Hex: string;
  pk65Hex: string;
  t: number;
  n: number;
  partyIds: string[];
}): { ok: true; policy: LadderPolicy; policyId: string; honesty: string } | { ok: false; detail: string } {
  const check = validatePolicyInput(input);
  if (!check.ok) return check;
  return { ok: true, policy: check.policy, policyId: check.policyId, honesty: LADDER_HONESTY };
}

export function previewLadderRung(input: {
  amount: number;
  thresholdAmount?: number;
}):
  | { ok: true; amount: number; thresholdAmount: number; rung: LadderRung; detail: string }
  | { ok: false; detail: string } {
  if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 2) {
    return { ok: false, detail: "amount is 1 to 2 QVUSD (testnet prices stay at 1 or 2)." };
  }
  const thresholdAmount = input.thresholdAmount ?? 5;
  if (!Number.isInteger(thresholdAmount) || thresholdAmount < 1 || thresholdAmount > 1) {
    return { ok: false, detail: "thresholdAmount is 1 QVUSD (1 = fast rung, 2 = threshold rung)." };
  }
  const rung = chooseRung(input.amount, thresholdAmount);
  return {
    ok: true,
    amount: input.amount,
    thresholdAmount,
    rung,
    detail:
      rung === "fast-44"
        ? `Amount ${input.amount} ≤ ${thresholdAmount}: use single ML-DSA-44 (fast rung).`
        : `Amount ${input.amount} > ${thresholdAmount}: need 2-of-3 threshold ML-DSA-65 + schedule (value rung).`,
  };
}

export async function releaseLadderPayment(input: {
  policy: LadderPolicy;
  cageId: string;
  beneficiary: string;
  amount: number;
  nonce: string;
  signatureHex: string;
  rung?: LadderRung;
  active?: number[];
  rounds?: RoundTranscripts;
  /** When true, anchor on HCS and ScheduleCreate the QVUSD transfer from cage. */
  schedule?: boolean;
  /** Additive: rung-policy (default) | rung-policy-w11 */
  mode?: "rung-policy" | "rung-policy-w11";
  /** W11 mode only: verified ML-DSA-batch STARK summary */
  mldsaBatchProof?: { rootHex: string; pqSound: true; level?: number; n?: number; scheme?: string };
}): Promise<
  | {
      ok: true;
      policyId: string;
      cageId: string;
      beneficiary: string;
      amount: number;
      rung: LadderRung;
      paymentHash: string;
      topicSequence: string | null;
      topicTx: string | null;
      scheduleId: string | null;
      scheduleTx: string | null;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string; refused?: true }
> {
  const policyCheck = validatePolicyInput({
    thresholdAmount: input.policy.thresholdAmount,
    pk44Hex: input.policy.pk44Hex,
    pk65Hex: input.policy.pk65Hex,
    t: input.policy.t,
    n: input.policy.n,
    partyIds: input.policy.partyIds,
    tokenId: input.policy.tokenId,
  });
  if (!policyCheck.ok) return policyCheck;

  const paymentCheck = validatePaymentInput({
    policyId: policyCheck.policyId,
    cageId: input.cageId,
    beneficiary: input.beneficiary,
    amount: input.amount,
    tokenId: policyCheck.policy.tokenId,
    nonce: input.nonce,
    rung: input.rung,
    thresholdAmount: policyCheck.policy.thresholdAmount,
  });
  if (!paymentCheck.ok) return paymentCheck;

  const verified = verifyLadderPayment({
    policy: policyCheck.policy,
    payment: paymentCheck.payment,
    signatureHex: input.signatureHex,
    active: input.active,
    rounds: input.rounds,
  });
  if (!verified.ok) return verified;

  // W11 (additive mode rung-policy-w11 only): value-65 requires verified ML-DSA-batch STARK.
  // Default mode rung-policy keeps prior behavior (no STARK required).
  const ladderMode = input.mode === "rung-policy-w11" ? "rung-policy-w11" : "rung-policy";
  if (ladderMode === "rung-policy-w11" && verified.rung === "value-65") {
    const proof = input.mldsaBatchProof as
      | { rootHex?: string; pqSound?: boolean; level?: number; n?: number; scheme?: string }
      | undefined;
    if (!proof || proof.pqSound !== true || !proof.rootHex || !/^[0-9a-f]{64}$/.test(proof.rootHex)) {
      return {
        ok: false,
        refused: true,
        detail: "W11 mode rung-policy-w11: value-65 needs verified ML-DSA-batch STARK (pqSound rootHex).",
      };
    }
    if (proof.scheme && !String(proof.scheme).includes("mldsa") && !String(proof.scheme).includes("stark")) {
      return { ok: false, refused: true, detail: "W11: mldsaBatchProof.scheme must be risc0-stark-mldsa* ." };
    }
  }


  let topicSequence: string | null = null;
  let topicTx: string | null = null;
  let scheduleId: string | null = null;
  let scheduleTx: string | null = null;

  if (input.schedule) {
    if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded; cannot schedule." };
    try {
      await withOperatorClient(async (sdk, client) => {
        const anchor: Record<string, unknown> = {
          v: LADDER_ANCHOR_SCHEMA,
          policyId: policyCheck.policyId,
          cageId: input.cageId,
          beneficiary: input.beneficiary,
          amount: input.amount,
          nonce: input.nonce,
          rung: verified.rung,
          paymentHash: verified.paymentHash,
          thresholdAmount: policyCheck.policy.thresholdAmount,
          honesty: verified.rung === "fast-44" ? "ladder-fast-44" : (ladderMode === "rung-policy-w11" ? "ladder-value-65-w11-mldsa-batch" : "ladder-value-65-threshold"),
        };
        if (ladderMode === "rung-policy-w11" && verified.rung === "value-65" && input.mldsaBatchProof) {
          anchor.mldsaBatchRoot = input.mldsaBatchProof.rootHex;
          anchor.mldsaBatchScheme = input.mldsaBatchProof.scheme ?? "risc0-stark-mldsa44-batch";
          anchor.w11 = true;
          anchor.mode = "rung-policy-w11";
        } else {
          anchor.mode = ladderMode;
        }
        if (verified.rung === "value-65" && input.rounds) {
          anchor.roundsRoot = input.rounds.roundsRoot;
          anchor.active = input.active ?? null;
          anchor.t = policyCheck.policy.t;
          anchor.n = policyCheck.policy.n;
        }
        let message = JSON.stringify(anchor);
        if (Buffer.byteLength(message) > 1024) {
          delete anchor.active;
          message = JSON.stringify(anchor);
        }
        if (Buffer.byteLength(message) > 1024) throw new Error("Ladder anchor exceeds HCS 1024-byte limit.");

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

        // Value rung always schedules; fast rung also schedules so both leave a ScheduleId for desk sign.
        const releaseTx = new sdk.TransferTransaction()
          .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(input.cageId), -input.amount)
          .addTokenTransfer(
            sdk.TokenId.fromString(TOKEN_ID),
            sdk.AccountId.fromString(input.beneficiary),
            input.amount,
          )
          .setTransactionMemo(`qvladdr:${input.nonce}`.slice(0, 100));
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
    rung: verified.rung,
    paymentHash: verified.paymentHash,
    topicSequence,
    topicTx,
    scheduleId,
    scheduleTx,
    honesty: LADDER_HONESTY,
    detail: input.schedule
      ? `Ladder ${verified.rung} verified, anchored on HCS, ScheduleCreate submitted.`
      : `Ladder ${verified.rung} verified. Pass schedule:true to anchor and ScheduleCreate.`,
  };
}

export async function readLadderAnchor(sequence: string): Promise<
  | {
      ok: true;
      sequence: number;
      rung: string;
      amount: number;
      paymentHash: string;
      policyId: string;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Sequence must be a topic number." };
  try {
    const response = await fetch(`${MIRROR}/topics/${TOPIC_ID}/messages/${sequence}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn-ladder/1" },
    });
    if (!response.ok) return { ok: false, detail: `Mirror HTTP ${response.status}` };
    const row = (await response.json()) as { sequence_number: number; message: string };
    const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as Record<string, unknown>;
    if (note.v !== LADDER_ANCHOR_SCHEMA) return { ok: false, detail: "Not a ladder anchor." };
    return {
      ok: true,
      sequence: row.sequence_number,
      rung: String(note.rung ?? ""),
      amount: Number(note.amount ?? 0),
      paymentHash: String(note.paymentHash ?? ""),
      policyId: String(note.policyId ?? ""),
      honesty: String(note.honesty ?? ""),
      detail: "Ladder payment anchor on the mirror.",
    };
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }
}

export { paymentHashOf, ACCOUNT };
