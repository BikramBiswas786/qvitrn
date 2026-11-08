import assert from "node:assert/strict";
import test from "node:test";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import {
  addressFromCompressedKey,
  personalSignHash,
  recoverPersonalSign,
  transferAuthorizationMessage,
} from "./payer.ts";

test("a personal signature recovers the address of the compressed account key", () => {
  const secret = secp256k1.utils.randomSecretKey();
  const compressed = secp256k1.getPublicKey(secret, true);
  const message = transferAuthorizationMessage("0.0.10721162", 10000, "stamp0001");
  const signed = secp256k1.sign(personalSignHash(message), secret, { format: "recovered" });
  const signature = new Uint8Array(65);
  signature.set(signed.slice(1), 0);
  signature[64] = signed[0]! + 27;
  const hex = Array.from(signature, (byte) => byte.toString(16).padStart(2, "0")).join("");
  const recovered = recoverPersonalSign(message, hex);
  const expected = addressFromCompressedKey(Array.from(compressed, (byte) => byte.toString(16).padStart(2, "0")).join(""));
  assert.equal(recovered, expected);
});

test("a signature over a different nonce does not recover as this payment", () => {
  const secret = secp256k1.utils.randomSecretKey();
  const message = transferAuthorizationMessage("0.0.10721162", 10000, "stamp0001");
  const signed = secp256k1.sign(personalSignHash(message), secret, { format: "recovered" });
  const signature = new Uint8Array(65);
  signature.set(signed.slice(1), 0);
  signature[64] = signed[0]! + 27;
  const hex = Array.from(signature, (byte) => byte.toString(16).padStart(2, "0")).join("");
  const recovered = recoverPersonalSign(transferAuthorizationMessage("0.0.10721162", 10000, "other"), hex);
  const expected = addressFromCompressedKey(
    Array.from(secp256k1.getPublicKey(secret, true), (byte) => byte.toString(16).padStart(2, "0")).join(""),
  );
  assert.notEqual(recovered, expected);
});
