import { addressFromCompressedKey, recoverPersonalSign, transferAuthorizationMessage } from "./payer";

export async function assertPayerSigned(input: {
  accountId: string;
  grossMicroUsd: number;
  nonce: string;
  signatureHex: string;
}): Promise<{ ok: true; address: string } | { ok: false; detail: string }> {
  if (!input.signatureHex) {
    return { ok: false, detail: "The payee has not signed the mint. Nothing was minted." };
  }
  if (!/^[0-9A-Za-z_-]{8,96}$/.test(input.nonce)) {
    return { ok: false, detail: "The payee signature needs a job nonce. Nothing was minted." };
  }
  const recovered = recoverPersonalSign(
    transferAuthorizationMessage(input.accountId, input.grossMicroUsd, input.nonce),
    input.signatureHex,
  );
  if (!recovered) {
    return { ok: false, detail: "The payment signature is not a 65-byte secp256k1 signature." };
  }
  let body: { key?: { _type?: string; key?: string } | null; evm_address?: string };
  try {
    const response = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${input.accountId}`, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return { ok: false, detail: "That payee is not on testnet." };
    body = (await response.json()) as { key?: { _type?: string; key?: string } | null; evm_address?: string };
  } catch {
    return { ok: false, detail: "The mirror node did not answer." };
  }
  // A brand-new account created from an EVM alias has no key on the mirror until its
  // first transaction. Its alias is the keccak address of its ECDSA key, so match on that.
  if (!body.key && typeof body.evm_address === "string" && /^0x[0-9a-fA-F]{40}$/.test(body.evm_address)) {
    if (body.evm_address.toLowerCase() === recovered.toLowerCase()) return { ok: true, address: body.evm_address.toLowerCase() };
    return { ok: false, detail: "The signature does not match this account's address." };
  }
  if (body.key?._type !== "ECDSA_SECP256K1" || typeof body.key.key !== "string") {
    return { ok: false, detail: "This account is not an ECDSA key. Hedera cannot use a post-quantum account key." };
  }
  const expected = addressFromCompressedKey(body.key.key);
  if (!expected || expected.toLowerCase() !== recovered.toLowerCase()) {
    return { ok: false, detail: "The signature does not match this account's ECDSA key." };
  }
  return { ok: true, address: expected };
}
