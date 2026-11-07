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
  const recovered = recoverPersonalSign(
    transferAuthorizationMessage(input.accountId, input.grossMicroUsd, input.nonce),
    input.signatureHex,
  );
  if (!recovered) {
    return { ok: false, detail: "The payment signature is not a 65-byte secp256k1 signature." };
  }
  let body: { key?: { _type?: string; key?: string } };
  try {
    const response = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${input.accountId}`);
    if (!response.ok) return { ok: false, detail: "That payee is not on testnet." };
    body = (await response.json()) as { key?: { _type?: string; key?: string } };
  } catch {
    return { ok: false, detail: "The mirror node did not answer." };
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
