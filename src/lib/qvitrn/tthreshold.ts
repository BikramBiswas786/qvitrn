import { sha384Hex, sha384Text } from "./hash";
import { fromHex, toHex, utf8 } from "./bytes";
import { ML_DSA_44, ML_DSA_65, TOKEN_ID } from "./constants";
import { verifyMlDsa44, verifyMlDsa65 } from "./mldsa";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";

export const TTHRESHOLD_SCHEMA = "q-vitrn/tthreshold@1";
export const TTHRESHOLD_POLICY_SCHEMA = "q-vitrn/tthreshold-policy@1";
export const TTHRESHOLD_ROUND_SCHEMA = "q-vitrn/tthreshold-round@1";
export const TTHRESHOLD_ANCHOR_SCHEMA = "q-vitrn/tthreshold-anchor@1";

export type ThresholdLevel = 44 | 65 | 87;

export const TTHRESHOLD_HONESTY =
  "True threshold ML-DSA (Mithril / ePrint 2026/013). Levels 44/65/87 via Threshold-ML-DSA Go PoC (vendored CIRCL fork); level 44 also via Rust threshold-ml-dsa 0.5.1. One FIPS-204 signature from T-of-N shares. Quorus Zenodo access-restricted; TALUS public repo not located. Academic PoC — not production. Desk relays digests only. App-wide single-signer paths remain ML-DSA-65.";

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;
const DIGEST = /^[0-9a-f]{96}$/;
const ID = /^[a-zA-Z0-9_-]{1,32}$/;

const LEVEL_BYTES: Record<ThresholdLevel, { pk: number; sig: number }> = {
  44: { pk: ML_DSA_44.publicKeyBytes, sig: ML_DSA_44.signatureBytes },
  65: { pk: ML_DSA_65.publicKeyBytes, sig: ML_DSA_65.signatureBytes },
  87: { pk: 2592, sig: 4627 },
};

export type TthresholdPolicy = {
  v: typeof TTHRESHOLD_POLICY_SCHEMA;
  t: number;
  n: number;
  level: ThresholdLevel;
  pkHex: string;
  partyIds: string[];
  tokenId: string;
  scheme: `threshold-ml-dsa-${ThresholdLevel}`;
};

export type TthresholdRelease = {
  v: typeof TTHRESHOLD_SCHEMA;
  policyId: string;
  cageId: string;
  beneficiary: string;
  amount: number;
  tokenId: string;
  nonce: string;
};

export type RoundTranscripts = {
  round1Hash: string;
  round2Hash: string;
  round3Hash: string;
  roundsRoot: string;
};

export function schemeOf(level: ThresholdLevel): TthresholdPolicy["scheme"] {
  return `threshold-ml-dsa-${level}`;
}

export function policyCanonical(policy: Omit<TthresholdPolicy, "v"> & { v?: string }): string {
  const ids = [...policy.partyIds].sort();
  const level = policy.level ?? 44;
  return [
    TTHRESHOLD_POLICY_SCHEMA,
    `scheme=${schemeOf(level)}`,
    `level=${level}`,
    `t=${policy.t}`,
    `n=${policy.n}`,
    `pkHex=${policy.pkHex.toLowerCase()}`,
    `tokenId=${policy.tokenId}`,
    ...ids.map((id) => `party=${id}`),
  ].join("\n");
}

export function policyIdOf(policy: TthresholdPolicy): string {
  return sha384Text(policyCanonical(policy));
}

export function releaseCanonical(release: TthresholdRelease): string {
  return [
    TTHRESHOLD_SCHEMA,
    release.policyId,
    release.cageId,
    release.beneficiary,
    String(release.amount),
    release.tokenId,
    release.nonce,
  ].join("\n");
}

export function releaseMessageBytes(release: TthresholdRelease): Uint8Array {
  return utf8(releaseCanonical(release));
}

export function releaseHashOf(release: TthresholdRelease): string {
  return sha384Hex(releaseMessageBytes(release));
}

function parseLevel(raw: unknown): ThresholdLevel | null {
  const n = Number(raw);
  if (n === 44 || n === 65 || n === 87) return n;
  return null;
}

export function validatePolicyInput(input: {
  t: number;
  n: number;
  pkHex: string;
  partyIds: string[];
  tokenId?: string;
  level?: number;
}): { ok: true; policy: TthresholdPolicy; policyId: string } | { ok: false; detail: string } {
  if (!Number.isInteger(input.t) || input.t < 2 || input.t > 8) {
    return { ok: false, detail: "t must be an integer from 2 to 8." };
  }
  if (!Number.isInteger(input.n) || input.n < 2 || input.n > 8) {
    return { ok: false, detail: "n must be an integer from 2 to 8." };
  }
  if (input.t > input.n) return { ok: false, detail: "t cannot exceed n." };
  const level = parseLevel(input.level ?? 65);
  if (!level) return { ok: false, detail: "level must be 44, 65, or 87." };
  if (!Array.isArray(input.partyIds) || input.partyIds.length !== input.n) {
    return { ok: false, detail: "partyIds length must equal n." };
  }
  const seen = new Set<string>();
  for (const id of input.partyIds) {
    if (typeof id !== "string" || !ID.test(id)) return { ok: false, detail: "Bad party id." };
    if (seen.has(id)) return { ok: false, detail: `Duplicate party id ${id}.` };
    seen.add(id);
  }
  const pkHex = String(input.pkHex ?? "").replace(/^0x/, "").toLowerCase();
  const need = LEVEL_BYTES[level].pk;
  if (!/^[0-9a-f]+$/.test(pkHex) || pkHex.length !== need * 2) {
    return { ok: false, detail: `pkHex must be ${need} bytes hex (ML-DSA-${level}).` };
  }
  const policy: TthresholdPolicy = {
    v: TTHRESHOLD_POLICY_SCHEMA,
    t: input.t,
    n: input.n,
    level,
    pkHex,
    partyIds: [...input.partyIds],
    tokenId: input.tokenId ?? TOKEN_ID,
    scheme: schemeOf(level),
  };
  return { ok: true, policy, policyId: policyIdOf(policy) };
}

export function validateReleaseInput(input: {
  policyId: string;
  cageId: string;
  beneficiary: string;
  amount: number;
  tokenId?: string;
  nonce: string;
}): { ok: true; release: TthresholdRelease } | { ok: false; detail: string } {
  if (!DIGEST.test(input.policyId)) return { ok: false, detail: "policyId must be SHA-384 hex." };
  if (!ACCOUNT.test(input.cageId)) return { ok: false, detail: "cageId looks like 0.0.123." };
  if (!ACCOUNT.test(input.beneficiary)) return { ok: false, detail: "beneficiary looks like 0.0.123." };
  if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 2) {
    return { ok: false, detail: "amount is 1 to 2 QVUSD (testnet prices stay at 1 or 2)." };
  }
  if (typeof input.nonce !== "string" || !/^[a-zA-Z0-9_-]{4,64}$/.test(input.nonce)) {
    return { ok: false, detail: "nonce is 4–64 letters, digits, _ or -." };
  }
  return {
    ok: true,
    release: {
      v: TTHRESHOLD_SCHEMA,
      policyId: input.policyId,
      cageId: input.cageId,
      beneficiary: input.beneficiary,
      amount: input.amount,
      tokenId: input.tokenId ?? TOKEN_ID,
      nonce: input.nonce,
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

function verifyByLevel(level: ThresholdLevel, sig: Uint8Array, msg: Uint8Array, pk: Uint8Array): boolean {
  if (level === 44) return verifyMlDsa44(sig, msg, pk);
  if (level === 65) return verifyMlDsa65(sig, msg, pk);
  try {
    return ml_dsa87.verify(sig, msg, pk);
  } catch {
    return false;
  }
}

/** Verify one FIPS-204 threshold signature over the release message. */
export function verifyThresholdSignature(input: {
  policy: TthresholdPolicy;
  release: TthresholdRelease;
  signatureHex: string;
  active: number[];
  rounds: RoundTranscripts;
}):
  | { ok: true; releaseHash: string; roundsRoot: string; detail: string }
  | { ok: false; detail: string } {
  if (input.release.policyId !== policyIdOf(input.policy)) {
    return { ok: false, detail: "policyId does not match the supplied policy." };
  }
  if (input.release.tokenId !== input.policy.tokenId) {
    return { ok: false, detail: "Release token does not match the policy token." };
  }
  const level = input.policy.level ?? 44;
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

  const sigHex = String(input.signatureHex ?? "").replace(/^0x/, "").toLowerCase();
  const needSig = LEVEL_BYTES[level].sig;
  if (!/^[0-9a-f]+$/.test(sigHex) || sigHex.length !== needSig * 2) {
    return { ok: false, detail: `signatureHex must be ${needSig} bytes hex (ML-DSA-${level}).` };
  }
  const message = releaseMessageBytes(input.release);
  const ok = verifyByLevel(level, fromHex(sigHex), message, fromHex(input.policy.pkHex));
  if (!ok) return { ok: false, detail: `ML-DSA-${level} verify failed over the release message.` };
  return {
    ok: true,
    releaseHash: releaseHashOf(input.release),
    roundsRoot: input.rounds.roundsRoot,
    detail: `${TTHRESHOLD_HONESTY} Verified with noble ml_dsa${level}.verify.`,
  };
}

export { toHex, fromHex, LEVEL_BYTES };
