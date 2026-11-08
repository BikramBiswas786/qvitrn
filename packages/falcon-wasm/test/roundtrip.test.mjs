import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { loadFalcon, FALCON_512, FALCON_1024 } from "../src/index.js";

describe("Falcon round-trip", () => {
  for (const level of [512, 1024]) {
    const sizes = level === 1024 ? FALCON_1024 : FALCON_512;
    it(`Falcon-${level} keygen/sign/verify + sizes`, async () => {
      const falcon = await loadFalcon();
      falcon.useSystemRng();
      const keys = falcon.keygen(level);
      assert.equal(keys.publicKey.length, sizes.publicKeyBytes);
      assert.equal(keys.secretKey.length, sizes.secretKeyBytes);
      const msg = new TextEncoder().encode(`qvitrn-falcon-${level}-roundtrip`);
      const sig = falcon.sign(keys.secretKey, msg, level);
      assert.equal(sig.length, sizes.signatureBytes);
      assert.equal(falcon.verify(keys.publicKey, msg, sig, level), true);
      const tampered = new Uint8Array(msg);
      tampered[0] ^= 0xff;
      assert.equal(falcon.verify(keys.publicKey, tampered, sig, level), false);
    });
  }
});
