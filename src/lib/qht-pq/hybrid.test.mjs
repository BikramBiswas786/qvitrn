import assert from "node:assert/strict";
import test from "node:test";
import { x25519 } from "@noble/curves/ed25519.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { hybridDecapsulate, hybridEncapsulate, hybridMasterKey } from "./hybrid.mjs";

test("hybrid master key is deterministic and binds the context", () => {
  const recipientKem = ml_kem768.keygen();
  const recipientClassic = x25519.utils.randomSecretKey();
  const recipientClassicPublic = x25519.getPublicKey(recipientClassic);
  const enc = hybridEncapsulate(recipientKem.publicKey, recipientClassicPublic);
  const dec = hybridDecapsulate(enc.kemCipherText, recipientKem.secretKey, enc.x25519EphemeralPublic, recipientClassic);
  assert.equal(Buffer.from(enc.pqSharedSecret).equals(Buffer.from(dec.pqSharedSecret)), true);
  assert.equal(Buffer.from(enc.classicSharedSecret).equals(Buffer.from(dec.classicSharedSecret)), true);

  const args = {
    pqSharedSecret: enc.pqSharedSecret,
    classicSharedSecret: enc.classicSharedSecret,
    chainId: "midnight:preview",
    contract: "671410eb82d1d8b5207972c0f8831dda380be6b61bb287d56ff93bd040d07006",
    keyIds: "qht:key:alice",
  };
  const a = hybridMasterKey(args);
  const b = hybridMasterKey(args);
  assert.equal(Buffer.from(a).equals(Buffer.from(b)), true);
  assert.equal(a.length, 32);

  const other = hybridMasterKey({ ...args, chainId: "midnight:mainnet" });
  assert.equal(Buffer.from(a).equals(Buffer.from(other)), false);
});

test("hybrid combiner rejects truncated secrets", () => {
  assert.throws(() => hybridMasterKey({
    pqSharedSecret: new Uint8Array(16),
    classicSharedSecret: new Uint8Array(32),
    chainId: "midnight:preview",
    contract: "c",
    keyIds: "k",
  }), /32 bytes/);
});
