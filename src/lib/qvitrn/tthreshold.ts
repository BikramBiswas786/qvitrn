import { sha384Hex, sha384Text } from "./hash";
import { fromHex, toHex, utf8 } from "./bytes";
import { ML_DSA_44, TOKEN_ID } from "./constants";
import { verifyMlDsa44 } from "./mldsa";

export const TTHRESHOLD_SCHEMA = "q-vitrn/tthreshold@1";
export const TTHRESHOLD_POLICY_SCHEMA = "q-vitrn/tthreshold-policy@1";
export const TTHRESHOLD_ROUND_SCHEMA = "q-vitrn/tthreshold-round@1";
export const TTHRESHOLD_ANCHOR_SCHEMA = "q-vitrn/tthreshold-anchor@1";

export const TTHRESHOLD_HONESTY =
  "True threshold ML-DSA-44 (Mithril / ePrint 2026/013 via threshold-ml-dsa 0.5.1). One FIPS-204 signature from T-of-N RSS shares; no party holds a full single-party secret. Open crates do not yet threshold-sign ML-DSA-65 (Quorus Zenodo restricted; TALUS/pulsar not public). Verified with @noble/post-quantum ml_dsa44.verify. Desk relays round digests only.";

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;
const DIGEST = /^[0-9a-f]{96}$/;
const ID = /^[a-zA-Z0-9_-]{1,32}$/;

export type TthresholdPolicy = {
  v: typeof TTHRESHOLD_POLICY_SCHEMA;
  t: number;
  n: number;
  pkHex: string;
  partyIds: string[];
  tokenId: string;
  scheme: "threshold-ml-dsa-44";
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

export function policyCanonical(policy: Omit<TthresholdPolicy, "v"> & { v?: string }): string {
  const ids = [...policy.partyIds].sort();
  return [
    TTHRESHOLD_POLICY_SCHEMA,
    "scheme=threshold-ml-dsa-44",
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

export function validatePolicyInput(input: {
  t: number;
  n: number;
  pkHex: string;
  partyIds: string[];
  tokenId?: string;
}): { ok: true; policy: TthresholdPolicy; policyId: string } | { ok: false; detail: string } {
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
  const pkHex = String(input.pkHex ?? "").replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(pkHex) || pkHex.length !== ML_DSA_44.publicKeyBytes * 2) {
    return { ok: false, detail: `pkHex must be ${ML_DSA_44.publicKeyBytes} bytes hex (ML-DSA-44).` };
  }
  const policy: TthresholdPolicy = {
    v: TTHRESHOLD_POLICY_SCHEMA,
    t: input.t,
    n: input.n,
    pkHex,
    partyIds: [...input.partyIds],
    tokenId: input.tokenId ?? TOKEN_ID,
    scheme: "threshold-ml-dsa-44",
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
  if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 100) {
    return { ok: false, detail: "amount is 1 to 100 QVUSD." };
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
  // CLI: Sha384(round1Hash_utf8 || round2Hash_utf8 || round3Hash_utf8)
  const root = sha384Hex(utf8(rounds.round1Hash + rounds.round2Hash + rounds.round3Hash));
  if (root !== rounds.roundsRoot) {
    return { ok: false, detail: "roundsRoot does not match SHA-384(round1||round2||round3)." };
  }
  return { ok: true };
}

/** Verify one FIPS-204 ML-DSA-44 signature over the release message. */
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
  if (!/^[0-9a-f]+$/.test(sigHex) || sigHex.length !== ML_DSA_44.signatureBytes * 2) {
    return { ok: false, detail: `signatureHex must be ${ML_DSA_44.signatureBytes} bytes hex (ML-DSA-44).` };
  }
  const message = releaseMessageBytes(input.release);
  const ok = verifyMlDsa44(fromHex(sigHex), message, fromHex(input.policy.pkHex));
  if (!ok) return { ok: false, detail: "ML-DSA-44 verify failed over the release message." };
  return {
    ok: true,
    releaseHash: releaseHashOf(input.release),
    roundsRoot: input.rounds.roundsRoot,
    detail: TTHRESHOLD_HONESTY,
  };
}

export { toHex, fromHex };
