import { sha384Hex, sha384Text } from "./hash";
import { fromHex, toHex, utf8 } from "./bytes";
import { ML_DSA_65, TOKEN_ID } from "./constants";
import { verifyMlDsa65 } from "./mldsa";

export const TESCROW_SCHEMA = "q-vitrn/tescrow@1";
export const TESCROW_POLICY_SCHEMA = "q-vitrn/tescrow-policy@1";
export const TESCROW_ANCHOR_SCHEMA = "q-vitrn/tescrow-anchor@1";

export type TescrowParty = { id: string; pkHex: string };

export type TescrowPolicy = {
  v: typeof TESCROW_POLICY_SCHEMA;
  k: number;
  m: number;
  parties: TescrowParty[];
  tokenId: string;
};

export type TescrowRelease = {
  v: typeof TESCROW_SCHEMA;
  policyId: string;
  cageId: string;
  beneficiary: string;
  amount: number;
  tokenId: string;
  nonce: string;
};

export type TescrowApproval = {
  partyId: string;
  signatureHex: string;
};

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;
const ID = /^[a-zA-Z0-9_-]{1,32}$/;
const DIGEST = /^[0-9a-f]{96}$/;

export function policyCanonical(policy: Omit<TescrowPolicy, "v"> & { v?: string }): string {
  const parties = [...policy.parties]
    .map((p) => ({ id: p.id, pkHex: p.pkHex.toLowerCase() }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const lines = [
    TESCROW_POLICY_SCHEMA,
    `k=${policy.k}`,
    `m=${policy.m}`,
    `tokenId=${policy.tokenId}`,
    ...parties.map((p) => `${p.id}:${p.pkHex}`),
  ];
  return lines.join("\n");
}

export function policyIdOf(policy: TescrowPolicy): string {
  return sha384Text(policyCanonical(policy));
}

export function releaseCanonical(release: TescrowRelease): string {
  return [
    TESCROW_SCHEMA,
    release.policyId,
    release.cageId,
    release.beneficiary,
    String(release.amount),
    release.tokenId,
    release.nonce,
  ].join("\n");
}

export function releaseMessageBytes(release: TescrowRelease): Uint8Array {
  return utf8(releaseCanonical(release));
}

export function approvalsDigest(approvals: TescrowApproval[]): string {
  const sorted = [...approvals]
    .map((a) => ({ partyId: a.partyId, signatureHex: a.signatureHex.toLowerCase() }))
    .sort((a, b) => (a.partyId < b.partyId ? -1 : a.partyId > b.partyId ? 1 : 0));
  const body = sorted.map((a) => `${a.partyId}:${a.signatureHex}`).join("\n");
  return sha384Text(`${TESCROW_SCHEMA}/approvals\n${body}`);
}

export function validatePolicyInput(input: {
  k: number;
  parties: TescrowParty[];
  tokenId?: string;
}): { ok: true; policy: TescrowPolicy; policyId: string } | { ok: false; detail: string } {
  if (!Number.isInteger(input.k) || input.k < 1 || input.k > 16) {
    return { ok: false, detail: "k must be an integer from 1 to 16." };
  }
  if (!Array.isArray(input.parties) || input.parties.length < 2 || input.parties.length > 16) {
    return { ok: false, detail: "Need 2 to 16 parties." };
  }
  if (input.k > input.parties.length) return { ok: false, detail: "k cannot exceed the number of parties." };
  const seen = new Set<string>();
  const parties: TescrowParty[] = [];
  for (const raw of input.parties) {
    if (!raw || typeof raw.id !== "string" || !ID.test(raw.id)) {
      return { ok: false, detail: "Each party id is 1–32 letters, digits, _ or -." };
    }
    if (seen.has(raw.id)) return { ok: false, detail: `Duplicate party id ${raw.id}.` };
    seen.add(raw.id);
    const pkHex = String(raw.pkHex ?? "").replace(/^0x/, "").toLowerCase();
    if (!/^[0-9a-f]+$/.test(pkHex) || pkHex.length !== ML_DSA_65.publicKeyBytes * 2) {
      return { ok: false, detail: `Party ${raw.id}: public key must be ${ML_DSA_65.publicKeyBytes} bytes hex.` };
    }
    parties.push({ id: raw.id, pkHex });
  }
  const policy: TescrowPolicy = {
    v: TESCROW_POLICY_SCHEMA,
    k: input.k,
    m: parties.length,
    parties,
    tokenId: input.tokenId ?? TOKEN_ID,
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
}): { ok: true; release: TescrowRelease } | { ok: false; detail: string } {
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
      v: TESCROW_SCHEMA,
      policyId: input.policyId,
      cageId: input.cageId,
      beneficiary: input.beneficiary,
      amount: input.amount,
      tokenId: input.tokenId ?? TOKEN_ID,
      nonce: input.nonce,
    },
  };
}

/** Verify k-of-m independent ML-DSA-65 signatures. Not a lattice threshold scheme. */
export function verifyQuorum(input: {
  policy: TescrowPolicy;
  release: TescrowRelease;
  approvals: TescrowApproval[];
}):
  | { ok: true; accepted: TescrowApproval[]; approvalsHash: string; detail: string }
  | { ok: false; detail: string } {
  if (input.release.policyId !== policyIdOf(input.policy)) {
    return { ok: false, detail: "policyId does not match the supplied policy." };
  }
  if (input.release.tokenId !== input.policy.tokenId) {
    return { ok: false, detail: "Release token does not match the policy token." };
  }
  if (!Array.isArray(input.approvals) || input.approvals.length < input.policy.k) {
    return { ok: false, detail: `Need at least ${input.policy.k} approvals.` };
  }
  const message = releaseMessageBytes(input.release);
  const byId = new Map(input.policy.parties.map((p) => [p.id, p]));
  const used = new Set<string>();
  const accepted: TescrowApproval[] = [];
  for (const raw of input.approvals) {
    if (!raw || typeof raw.partyId !== "string" || !byId.has(raw.partyId)) {
      return { ok: false, detail: "Approval names an unknown party." };
    }
    if (used.has(raw.partyId)) return { ok: false, detail: `Duplicate approval from ${raw.partyId}.` };
    const sigHex = String(raw.signatureHex ?? "").replace(/^0x/, "").toLowerCase();
    if (!/^[0-9a-f]+$/.test(sigHex) || sigHex.length !== ML_DSA_65.signatureBytes * 2) {
      return { ok: false, detail: `Signature from ${raw.partyId} is not ML-DSA-65 length.` };
    }
    const party = byId.get(raw.partyId)!;
    const ok = verifyMlDsa65(fromHex(sigHex), message, fromHex(party.pkHex));
    if (!ok) return { ok: false, detail: `ML-DSA-65 verify failed for ${raw.partyId}.` };
    used.add(raw.partyId);
    accepted.push({ partyId: raw.partyId, signatureHex: sigHex });
    if (accepted.length >= input.policy.k) break;
  }
  if (accepted.length < input.policy.k) {
    return { ok: false, detail: `Only ${accepted.length} of ${input.policy.k} approvals verified.` };
  }
  return {
    ok: true,
    accepted,
    approvalsHash: approvalsDigest(accepted),
    detail:
      "Quorum verified as independent ML-DSA-65 multi-signatures (aggregation), not a true lattice threshold scheme.",
  };
}

export function sha384OfCanonicalRelease(release: TescrowRelease): string {
  return sha384Hex(releaseMessageBytes(release));
}
