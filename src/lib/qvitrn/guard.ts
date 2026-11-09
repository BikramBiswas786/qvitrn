import { sha384Hex, sha384Text } from "./hash";
import { fromHex, toHex, utf8 } from "./bytes";
import { ML_DSA_65, TOKEN_ID } from "./constants";
import { verifyMlDsa65 } from "./mldsa";

export const GUARD_SCHEMA = "q-vitrn/guard@1";
export const GUARD_SPEND_SCHEMA = "q-vitrn/guard-spend@1";
export const GUARD_RECEIPT_SCHEMA = "q-vitrn/guard-receipt@1";

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;
const DIGEST = /^[0-9a-f]{96}$/;
const NONCE = /^[A-Za-z0-9_-]{4,64}$/;

export type GuardRegistration = {
  v: typeof GUARD_SCHEMA;
  accountId: string;
  pkSha384: string;
  nonce: string;
};

export type GuardSpend = {
  v: typeof GUARD_SPEND_SCHEMA;
  accountId: string;
  to: string;
  amount: number;
  tokenId: string;
  nonce: string;
  expiry: number;
};

export function pkSha384Of(pkHex: string): string {
  const hex = pkHex.replace(/^0x/, "").toLowerCase();
  return sha384Hex(fromHex(hex));
}

export function registrationCanonical(reg: GuardRegistration): string {
  return [GUARD_SCHEMA, reg.accountId, reg.pkSha384, reg.nonce].join("\n");
}

export function registrationIdOf(reg: GuardRegistration): string {
  return sha384Text(registrationCanonical(reg));
}

export function spendCanonical(spend: GuardSpend): string {
  return [
    GUARD_SPEND_SCHEMA,
    spend.accountId,
    spend.to,
    String(spend.amount),
    spend.tokenId,
    spend.nonce,
    String(spend.expiry),
  ].join("\n");
}

export function spendMessageBytes(spend: GuardSpend): Uint8Array {
  return utf8(spendCanonical(spend));
}

export function spendHashOf(spend: GuardSpend): string {
  return sha384Text(spendCanonical(spend));
}

export function validateRegistrationInput(input: {
  accountId: string;
  pkHex: string;
  nonce: string;
}):
  | { ok: true; registration: GuardRegistration; pkHex: string; registrationId: string }
  | { ok: false; detail: string } {
  if (!ACCOUNT.test(input.accountId)) return { ok: false, detail: "accountId looks like 0.0.123." };
  const pkHex = String(input.pkHex ?? "").replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(pkHex) || pkHex.length !== ML_DSA_65.publicKeyBytes * 2) {
    return { ok: false, detail: `pkHex must be ${ML_DSA_65.publicKeyBytes} bytes hex (ML-DSA-65).` };
  }
  if (!NONCE.test(input.nonce)) return { ok: false, detail: "nonce is 4–64 letters, digits, _ or -." };
  const registration: GuardRegistration = {
    v: GUARD_SCHEMA,
    accountId: input.accountId,
    pkSha384: pkSha384Of(pkHex),
    nonce: input.nonce,
  };
  return { ok: true, registration, pkHex, registrationId: registrationIdOf(registration) };
}

export function validateSpendInput(input: {
  accountId: string;
  to: string;
  amount: number;
  tokenId?: string;
  nonce: string;
  expiry: number;
}): { ok: true; spend: GuardSpend } | { ok: false; detail: string } {
  if (!ACCOUNT.test(input.accountId)) return { ok: false, detail: "accountId (cage) looks like 0.0.123." };
  if (!ACCOUNT.test(input.to)) return { ok: false, detail: "to looks like 0.0.123." };
  if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 2) {
    return { ok: false, detail: "amount is 1 to 2 QVUSD (testnet prices stay at 1 or 2)." };
  }
  if (!NONCE.test(input.nonce)) return { ok: false, detail: "nonce is 4–64 letters, digits, _ or -." };
  if (!Number.isSafeInteger(input.expiry) || input.expiry < 1) {
    return { ok: false, detail: "expiry must be a unix-seconds integer." };
  }
  const now = Math.floor(Date.now() / 1000);
  if (input.expiry < now - 30) return { ok: false, detail: "Spend intent has expired." };
  if (input.expiry > now + 7 * 24 * 3600) {
    return { ok: false, detail: "expiry must be within 7 days." };
  }
  return {
    ok: true,
    spend: {
      v: GUARD_SPEND_SCHEMA,
      accountId: input.accountId,
      to: input.to,
      amount: input.amount,
      tokenId: input.tokenId ?? TOKEN_ID,
      nonce: input.nonce,
      expiry: input.expiry,
    },
  };
}

/** Verify ML-DSA-65 over the canonical spend intent. */
export function verifySpendSignature(input: {
  spend: GuardSpend;
  pkHex: string;
  signatureHex: string;
  expectedPkSha384?: string;
}): { ok: true; spendHash: string; detail: string } | { ok: false; detail: string } {
  const pkHex = input.pkHex.replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(pkHex) || pkHex.length !== ML_DSA_65.publicKeyBytes * 2) {
    return { ok: false, detail: "pkHex is not ML-DSA-65 length." };
  }
  const pkSha = pkSha384Of(pkHex);
  if (input.expectedPkSha384 && input.expectedPkSha384 !== pkSha) {
    return { ok: false, detail: "Public key does not match the registered pkSha384." };
  }
  const sigHex = input.signatureHex.replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(sigHex) || sigHex.length !== ML_DSA_65.signatureBytes * 2) {
    return { ok: false, detail: "signatureHex is not ML-DSA-65 length." };
  }
  const ok = verifyMlDsa65(fromHex(sigHex), spendMessageBytes(input.spend), fromHex(pkHex));
  if (!ok) return { ok: false, detail: "ML-DSA-65 verify failed over the spend intent." };
  return {
    ok: true,
    spendHash: spendHashOf(input.spend),
    detail: "Spend intent verified with ML-DSA-65. Classical schedule may proceed.",
  };
}

export function isDigest(value: string): boolean {
  return DIGEST.test(value);
}


export const GUARD_COMMIT_SCHEMA = "q-vitrn/guard-commit@1";
export const GUARD_REVEAL_SCHEMA = "q-vitrn/guard-reveal@1";

/**
 * Babbush et al. 2026 (arXiv resource estimates for secp256k1 ECDLP):
 * ≤1200 logical qubits / ≤90M Toffoli, or ≤1450 / ≤70M; optimistic physical
 * estimates under half a million qubits with attack times on the order of
 * minutes for on-spend races. The desk therefore bounds classical-key
 * exposure with a PQ-signed commit → wait N consensus seconds → reveal.
 */
export const QUANTUM_CLOCK_CITATION =
  "Babbush et al. 2026 secp256k1 ECDLP resource estimates (≤1200–1450 logical qubits; optimistic physical attacks on the order of minutes).";

/** Default confirmation window for testnet demos (seconds). */
export const DEFAULT_CLOCK_WINDOW_SECONDS = 12;

export type GuardCommit = {
  v: typeof GUARD_COMMIT_SCHEMA;
  accountId: string;
  to: string;
  amount: number;
  tokenId: string;
  nonce: string;
  /** Unix seconds when reveal becomes eligible. */
  revealAfter: number;
  windowSeconds: number;
  spendHash: string;
};

export function commitCanonical(commit: GuardCommit): string {
  return [
    GUARD_COMMIT_SCHEMA,
    commit.accountId,
    commit.to,
    String(commit.amount),
    commit.tokenId,
    commit.nonce,
    String(commit.revealAfter),
    String(commit.windowSeconds),
    commit.spendHash,
  ].join("\n");
}

export function commitMessageBytes(commit: GuardCommit): Uint8Array {
  return utf8(commitCanonical(commit));
}

export function commitHashOf(commit: GuardCommit): string {
  return sha384Text(commitCanonical(commit));
}

export function validateCommitInput(input: {
  accountId: string;
  to: string;
  amount: number;
  tokenId?: string;
  nonce: string;
  windowSeconds?: number;
  spend: GuardSpend;
}): { ok: true; commit: GuardCommit } | { ok: false; detail: string } {
  const spendCheck = validateSpendInput({
    accountId: input.accountId,
    to: input.to,
    amount: input.amount,
    tokenId: input.tokenId,
    nonce: input.nonce,
    expiry: input.spend.expiry,
  });
  if (!spendCheck.ok) return spendCheck;
  const windowSeconds =
    input.windowSeconds === undefined ? DEFAULT_CLOCK_WINDOW_SECONDS : input.windowSeconds;
  if (!Number.isInteger(windowSeconds) || windowSeconds < 5 || windowSeconds > 3600) {
    return { ok: false, detail: "windowSeconds must be an integer from 5 to 3600." };
  }
  const now = Math.floor(Date.now() / 1000);
  const commit: GuardCommit = {
    v: GUARD_COMMIT_SCHEMA,
    accountId: spendCheck.spend.accountId,
    to: spendCheck.spend.to,
    amount: spendCheck.spend.amount,
    tokenId: spendCheck.spend.tokenId,
    nonce: spendCheck.spend.nonce,
    revealAfter: now + windowSeconds,
    windowSeconds,
    spendHash: spendHashOf(spendCheck.spend),
  };
  return { ok: true, commit };
}

export function verifyCommitSignature(input: {
  commit: GuardCommit;
  pkHex: string;
  signatureHex: string;
  expectedPkSha384?: string;
}): { ok: true; commitHash: string; detail: string } | { ok: false; detail: string } {
  const pkHex = input.pkHex.replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(pkHex) || pkHex.length !== ML_DSA_65.publicKeyBytes * 2) {
    return { ok: false, detail: "pkHex is not ML-DSA-65 length." };
  }
  const pkSha = pkSha384Of(pkHex);
  if (input.expectedPkSha384 && input.expectedPkSha384 !== pkSha) {
    return { ok: false, detail: "Public key does not match the registered pkSha384." };
  }
  const sigHex = input.signatureHex.replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(sigHex) || sigHex.length !== ML_DSA_65.signatureBytes * 2) {
    return { ok: false, detail: "signatureHex is not ML-DSA-65 length." };
  }
  const ok = verifyMlDsa65(fromHex(sigHex), commitMessageBytes(input.commit), fromHex(pkHex));
  if (!ok) return { ok: false, detail: "ML-DSA-65 verify failed over the clock commit." };
  return {
    ok: true,
    commitHash: commitHashOf(input.commit),
    detail: `Clock commit verified. Reveal eligible after ${input.commit.revealAfter} (window ${input.commit.windowSeconds}s). ${QUANTUM_CLOCK_CITATION}`,
  };
}

export const GUARD_BOND_SCHEMA = "q-vitrn/guard-bond@1";
export const GUARD_BOND_RETURN_SCHEMA = "q-vitrn/guard-bond-return@1";
export const GUARD_SLASH_SCHEMA = "q-vitrn/guard-slash@1";

export const BONDED_GUARD_HONESTY =
  "I2 CRQC-clock bonded on-spend. Commit→wait→reveal plus a slashable QVUSD bond. An early reveal or equivocation lets the challenger claim the bond via 2-of-2 / schedule. This is an economic deterrent calibrated to Babbush/IonQ clocks — not Shor-proof and not a substitute for PQ account keys. Desk-held test keys only.";

export const DEFAULT_BOND_AMOUNT = 2;

export type GuardBond = {
  v: typeof GUARD_BOND_SCHEMA;
  commitHash: string;
  bondCageId: string;
  spender: string;
  challenger: string;
  bondAmount: number;
  tokenId: string;
  nonce: string;
};

export function bondCanonical(bond: GuardBond): string {
  return [
    GUARD_BOND_SCHEMA,
    bond.commitHash,
    bond.bondCageId,
    bond.spender,
    bond.challenger,
    String(bond.bondAmount),
    bond.tokenId,
    bond.nonce,
  ].join("\n");
}

export function bondHashOf(bond: GuardBond): string {
  return sha384Text(bondCanonical(bond));
}

export function validateBondInput(input: {
  commitHash: string;
  bondCageId: string;
  spender: string;
  challenger: string;
  bondAmount?: number;
  tokenId?: string;
  nonce: string;
}): { ok: true; bond: GuardBond } | { ok: false; detail: string } {
  if (!DIGEST.test(input.commitHash)) return { ok: false, detail: "commitHash must be SHA-384 hex." };
  if (!ACCOUNT.test(input.bondCageId)) return { ok: false, detail: "bondCageId looks like 0.0.123." };
  if (!ACCOUNT.test(input.spender)) return { ok: false, detail: "spender looks like 0.0.123." };
  if (!ACCOUNT.test(input.challenger)) return { ok: false, detail: "challenger looks like 0.0.123." };
  if (input.spender === input.challenger) return { ok: false, detail: "spender and challenger must differ." };
  const bondAmount = input.bondAmount ?? DEFAULT_BOND_AMOUNT;
  if (!Number.isInteger(bondAmount) || bondAmount < 1 || bondAmount > 2) {
    return { ok: false, detail: "bondAmount is 1 to 2 QVUSD (testnet prices stay at 1 or 2)." };
  }
  if (!NONCE.test(input.nonce)) return { ok: false, detail: "nonce is 4–64 letters, digits, _ or -." };
  return {
    ok: true,
    bond: {
      v: GUARD_BOND_SCHEMA,
      commitHash: input.commitHash,
      bondCageId: input.bondCageId,
      spender: input.spender,
      challenger: input.challenger,
      bondAmount,
      tokenId: input.tokenId ?? TOKEN_ID,
      nonce: input.nonce,
    },
  };
}

/** Equivocation: two commits share accountId+nonce but disagree on spendHash. */
export function detectEquivocation(
  a: { accountId: string; nonce: string; spendHash: string },
  b: { accountId: string; nonce: string; spendHash: string },
): { ok: true; equivocation: true; detail: string } | { ok: false; detail: string } {
  if (a.accountId !== b.accountId || a.nonce !== b.nonce) {
    return { ok: false, detail: "Not the same spend slot (accountId+nonce)." };
  }
  if (a.spendHash === b.spendHash) {
    return { ok: false, detail: "spendHashes match — not an equivocation." };
  }
  return {
    ok: true,
    equivocation: true,
    detail: "Equivocation: same accountId+nonce, conflicting spendHash. Bond slashable to challenger.",
  };
}

export { toHex, fromHex };


/** W12: bond slash authorized only by a 2-of-3 threshold ML-DSA-65 signature. */
export const GUARD_SLASH_THRESHOLD_SCHEMA = "q-vitrn/guard-slash-threshold@1";

export const GUARD_SLASH_THRESHOLD_HONESTY =
  "W12 Guard bond slash requires a 2-of-3 threshold ML-DSA-65 (Mithril / CIRCL PoC) over the slash canonical before the Hedera schedule moves QVUSD. Desk-held test keys only. Economic deterrent — not Shor-proof. Academic PoC.";

export type GuardSlashThresholdAuth = {
  v: typeof GUARD_SLASH_THRESHOLD_SCHEMA;
  bondHash: string;
  bondCageId: string;
  challenger: string;
  bondAmount: number;
  reason: "early-reveal" | "equivocation";
  evidenceHash: string;
  policyId: string;
  nonce: string;
};

export function slashThresholdCanonical(auth: GuardSlashThresholdAuth): string {
  return [
    GUARD_SLASH_THRESHOLD_SCHEMA,
    auth.bondHash,
    auth.bondCageId,
    auth.challenger,
    String(auth.bondAmount),
    `reason=${auth.reason}`,
    auth.evidenceHash,
    auth.policyId,
    auth.nonce,
  ].join("\n");
}

export function slashThresholdMessageBytes(auth: GuardSlashThresholdAuth): Uint8Array {
  return utf8(slashThresholdCanonical(auth));
}

export function slashThresholdHashOf(auth: GuardSlashThresholdAuth): string {
  return sha384Text(slashThresholdCanonical(auth));
}

export function evidenceHashOf(evidence: Record<string, unknown>): string {
  return sha384Text(JSON.stringify(evidence));
}
