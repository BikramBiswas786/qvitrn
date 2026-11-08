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
  if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 100) {
    return { ok: false, detail: "amount is 1 to 100 QVUSD." };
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

export { toHex, fromHex };
