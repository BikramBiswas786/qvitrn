import { sha384Hex, sha384Text } from "./hash";
import { fromHex, toHex, utf8 } from "./bytes";
import { ML_DSA_44, ML_DSA_65, TOKEN_ID } from "./constants";
import { verifyMlDsa44, verifyMlDsa65 } from "./mldsa";

export const LADDER_SCHEMA = "q-vitrn/ladder@1";
export const LADDER_POLICY_SCHEMA = "q-vitrn/ladder-policy@1";
export const LADDER_ANCHOR_SCHEMA = "q-vitrn/ladder-anchor@1";

/** Amounts at or below this QVUSD use the fast ML-DSA-44 rung; above need threshold ML-DSA-65. */
export const LADDER_DEFAULT_THRESHOLD = 1;

export type LadderRung = "fast-44" | "value-65";

export const LADDER_HONESTY =
  "I1 Dual-parameter payment ladder (q-vitrn/ladder@1). Small payments (≤ threshold QVUSD) use one ML-DSA-44 signature for latency; larger payments require 2-of-3 threshold ML-DSA-65 (CIRCL / Mithril line) and a Hedera schedule. A Module-LWE break kills both rungs — this is not two independent hardness assumptions. App-wide single-signer paths remain ML-DSA-65. Academic desk PoC — not production.";

export type LadderPolicy = {
  v: typeof LADDER_POLICY_SCHEMA;
  thresholdAmount: number;
  pk44Hex: string;
  pk65Hex: string;
  t: number;
  n: number;
  partyIds: string[];
  tokenId: string;
};

export type LadderPayment = {
  v: typeof LADDER_SCHEMA;
  policyId: string;
  cageId: string;
  beneficiary: string;
  amount: number;
  tokenId: string;
  nonce: string;
  rung: LadderRung;
};

export type RoundTranscripts = {
  round1Hash: string;
  round2Hash: string;
  round3Hash: string;
  roundsRoot: string;
};

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;
const DIGEST = /^[0-9a-f]{96}$/;
const ID = /^[a-zA-Z0-9_-]{1,32}$/;

export function chooseRung(amount: number, thresholdAmount = LADDER_DEFAULT_THRESHOLD): LadderRung {
  return amount <= thresholdAmount ? "fast-44" : "value-65";
}

export function policyCanonical(policy: Omit<LadderPolicy, "v"> & { v?: string }): string {
  const ids = [...policy.partyIds].sort();
  return [
    LADDER_POLICY_SCHEMA,
    `thresholdAmount=${policy.thresholdAmount}`,
    `pk44Hex=${policy.pk44Hex.toLowerCase()}`,
    `pk65Hex=${policy.pk65Hex.toLowerCase()}`,
    `t=${policy.t}`,
    `n=${policy.n}`,
    `tokenId=${policy.tokenId}`,
    ...ids.map((id) => `party=${id}`),
  ].join("\n");
}

export function policyIdOf(policy: LadderPolicy): string {
  return sha384Text(policyCanonical(policy));
}

export function paymentCanonical(payment: LadderPayment): string {
  return [
    LADDER_SCHEMA,
    payment.policyId,
    payment.cageId,
    payment.beneficiary,
    String(payment.amount),
    payment.tokenId,
    payment.nonce,
    `rung=${payment.rung}`,
  ].join("\n");
}

export function paymentMessageBytes(payment: LadderPayment): Uint8Array {
  return utf8(paymentCanonical(payment));
}

export function paymentHashOf(payment: LadderPayment): string {
  return sha384Hex(paymentMessageBytes(payment));
}

export function validatePolicyInput(input: {
  thresholdAmount?: number;
  pk44Hex: string;
  pk65Hex: string;
  t: number;
  n: number;
  partyIds: string[];
  tokenId?: string;
}): { ok: true; policy: LadderPolicy; policyId: string } | { ok: false; detail: string } {
  const thresholdAmount = input.thresholdAmount ?? LADDER_DEFAULT_THRESHOLD;
  if (!Number.isInteger(thresholdAmount) || thresholdAmount < 1 || thresholdAmount > 1) {
    return { ok: false, detail: "thresholdAmount is 1 QVUSD: 1 QVUSD takes the fast ML-DSA-44 rung, 2 QVUSD needs threshold ML-DSA-65 (prices stay at 1 or 2)." };
  }
  if (!Number.isInteger(input.t) || input.t < 2 || input.t > 8) {
    return { ok: false, detail: "t must be an integer from 2 to 8." };
  }
  if (!Number.isInteger(input.n) || input.n < 2 || input.n > 8) {
    return { ok: false, detail: "n must be an integer from 2 to 8." };
  }
  if (input.t > input.n) return { ok: false, detail: "t cannot exceed n." };
  if (!Array.isArray(input.partyIds) || input.partyIds.length !== input.n) {
    return { ok: false, detail: "partyIds length must equal n." };
  }
  const seen = new Set<string>();
  for (const id of input.partyIds) {
    if (typeof id !== "string" || !ID.test(id)) return { ok: false, detail: "Bad party id." };
    if (seen.has(id)) return { ok: false, detail: `Duplicate party id ${id}.` };
    seen.add(id);
  }
  const pk44Hex = String(input.pk44Hex ?? "").replace(/^0x/, "").toLowerCase();
  const pk65Hex = String(input.pk65Hex ?? "").replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(pk44Hex) || pk44Hex.length !== ML_DSA_44.publicKeyBytes * 2) {
    return { ok: false, detail: `pk44Hex must be ${ML_DSA_44.publicKeyBytes} bytes hex (ML-DSA-44).` };
  }
  if (!/^[0-9a-f]+$/.test(pk65Hex) || pk65Hex.length !== ML_DSA_65.publicKeyBytes * 2) {
    return { ok: false, detail: `pk65Hex must be ${ML_DSA_65.publicKeyBytes} bytes hex (ML-DSA-65).` };
  }
  const policy: LadderPolicy = {
    v: LADDER_POLICY_SCHEMA,
    thresholdAmount,
    pk44Hex,
    pk65Hex,
    t: input.t,
    n: input.n,
    partyIds: [...input.partyIds],
    tokenId: input.tokenId ?? TOKEN_ID,
  };
  return { ok: true, policy, policyId: policyIdOf(policy) };
}

export function validatePaymentInput(input: {
  policyId: string;
  cageId: string;
  beneficiary: string;
  amount: number;
  tokenId?: string;
  nonce: string;
  rung?: LadderRung;
  thresholdAmount?: number;
}): { ok: true; payment: LadderPayment } | { ok: false; detail: string } {
  if (!DIGEST.test(input.policyId)) return { ok: false, detail: "policyId must be SHA-384 hex." };
  if (!ACCOUNT.test(input.cageId)) return { ok: false, detail: "cageId looks like 0.0.123." };
  if (!ACCOUNT.test(input.beneficiary)) return { ok: false, detail: "beneficiary looks like 0.0.123." };
  if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 2) {
    return { ok: false, detail: "amount is 1 to 2 QVUSD (testnet prices stay at 1 or 2)." };
  }
  if (typeof input.nonce !== "string" || !/^[a-zA-Z0-9_-]{4,64}$/.test(input.nonce)) {
    return { ok: false, detail: "nonce is 4–64 letters, digits, _ or -." };
  }
  const thresholdAmount = input.thresholdAmount ?? LADDER_DEFAULT_THRESHOLD;
  const required = chooseRung(input.amount, thresholdAmount);
  const rung = input.rung ?? required;
  if (rung !== "fast-44" && rung !== "value-65") {
    return { ok: false, detail: "rung must be fast-44 or value-65." };
  }
  if (rung !== required) {
    return {
      ok: false,
      detail: `Rung mismatch: amount ${input.amount} requires ${required} (threshold ${thresholdAmount}).`,
    };
  }
  return {
    ok: true,
    payment: {
      v: LADDER_SCHEMA,
      policyId: input.policyId,
      cageId: input.cageId,
      beneficiary: input.beneficiary,
      amount: input.amount,
      tokenId: input.tokenId ?? TOKEN_ID,
      nonce: input.nonce,
      rung,
    },
  };
}

export function validateRounds(rounds: RoundTranscripts): { ok: true } | { ok: false; detail: string } {
  for (const key of ["round1Hash", "round2Hash", "round3Hash", "roundsRoot"] as const) {
    const value = rounds[key];
    if (typeof value !== "string" || !DIGEST.test(value)) {
      return { ok: false, detail: `${key} must be SHA-384 hex.` };
    }
  }
  const root = sha384Hex(utf8(rounds.round1Hash + rounds.round2Hash + rounds.round3Hash));
  if (root !== rounds.roundsRoot) {
    return { ok: false, detail: "roundsRoot does not match SHA-384(round1||round2||round3)." };
  }
  return { ok: true };
}

/**
 * Verify a ladder payment. Hard-refuse: large amount with ML-DSA-44 material.
 */
export function verifyLadderPayment(input: {
  policy: LadderPolicy;
  payment: LadderPayment;
  signatureHex: string;
  active?: number[];
  rounds?: RoundTranscripts;
}):
  | { ok: true; paymentHash: string; rung: LadderRung; detail: string }
  | { ok: false; detail: string; refused?: true } {
  if (input.payment.policyId !== policyIdOf(input.policy)) {
    return { ok: false, detail: "policyId does not match the supplied policy." };
  }
  if (input.payment.tokenId !== input.policy.tokenId) {
    return { ok: false, detail: "Payment token does not match the policy token." };
  }

  const required = chooseRung(input.payment.amount, input.policy.thresholdAmount);
  if (input.payment.rung !== required) {
    return {
      ok: false,
      refused: true,
      detail: `Refused: amount ${input.payment.amount} requires rung ${required}, got ${input.payment.rung}.`,
    };
  }

  const sigHex = String(input.signatureHex ?? "").replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(sigHex)) return { ok: false, detail: "signatureHex must be hex." };

  // Hard rule: large payment cannot be authorized by a 44-sized signature.
  if (required === "value-65" && sigHex.length === ML_DSA_44.signatureBytes * 2) {
    return {
      ok: false,
      refused: true,
      detail: `Refused: amount ${input.payment.amount} > ${input.policy.thresholdAmount} cannot use ML-DSA-44. Need threshold ML-DSA-65.`,
    };
  }
  if (required === "value-65" && input.payment.rung === "fast-44") {
    return {
      ok: false,
      refused: true,
      detail: "Refused: fast-44 rung cannot unlock a value-65 payment.",
    };
  }

  const message = paymentMessageBytes(input.payment);

  if (required === "fast-44") {
    if (sigHex.length !== ML_DSA_44.signatureBytes * 2) {
      return { ok: false, detail: `signatureHex must be ${ML_DSA_44.signatureBytes} bytes hex (ML-DSA-44).` };
    }
    const ok = verifyMlDsa44(fromHex(sigHex), message, fromHex(input.policy.pk44Hex));
    if (!ok) return { ok: false, detail: "ML-DSA-44 verify failed over the ladder payment." };
    return {
      ok: true,
      paymentHash: paymentHashOf(input.payment),
      rung: "fast-44",
      detail: `${LADDER_HONESTY} Verified fast rung with noble ml_dsa44.verify.`,
    };
  }

  // value-65 threshold
  if (sigHex.length !== ML_DSA_65.signatureBytes * 2) {
    return { ok: false, detail: `signatureHex must be ${ML_DSA_65.signatureBytes} bytes hex (ML-DSA-65).` };
  }
  if (!input.rounds) return { ok: false, detail: "value-65 rung needs round transcripts." };
  if (!Array.isArray(input.active) || input.active.length !== input.policy.t) {
    return { ok: false, detail: `Need exactly t=${input.policy.t} active party indices.` };
  }
  const seen = new Set<number>();
  for (const id of input.active) {
    if (!Number.isInteger(id) || id < 0 || id >= input.policy.n) {
      return { ok: false, detail: "Active party index out of range." };
    }
    if (seen.has(id)) return { ok: false, detail: "Duplicate active party." };
    seen.add(id);
  }
  const roundsCheck = validateRounds(input.rounds);
  if (!roundsCheck.ok) return roundsCheck;
  const ok = verifyMlDsa65(fromHex(sigHex), message, fromHex(input.policy.pk65Hex));
  if (!ok) return { ok: false, detail: "ML-DSA-65 threshold verify failed over the ladder payment." };
  return {
    ok: true,
    paymentHash: paymentHashOf(input.payment),
    rung: "value-65",
    detail: `${LADDER_HONESTY} Verified value rung with noble ml_dsa65.verify (threshold).`,
  };
}

export { toHex, fromHex };
