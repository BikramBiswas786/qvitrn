import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex } from "@noble/hashes/utils.js";

const TESCROW_SCHEMA = "q-vitrn/tescrow@1";
const TESCROW_POLICY_SCHEMA = "q-vitrn/tescrow-policy@1";

function sha384Text(value) {
  return createHash("sha384").update(value, "utf8").digest("hex");
}

test("2-of-3 ML-DSA approvals over q-vitrn/tescrow@1", () => {
  const parties = ["alice", "bob", "carol"].map((id) => {
    const { publicKey, secretKey } = ml_dsa65.keygen();
    return { id, publicKey, secretKey, pkHex: bytesToHex(publicKey) };
  });
  const policyLines = [
    TESCROW_POLICY_SCHEMA,
    "k=2",
    "m=3",
    "tokenId=0.0.11345194",
    ...[...parties].sort((a, b) => (a.id < b.id ? -1 : 1)).map((p) => `${p.id}:${p.pkHex}`),
  ];
  const policyId = sha384Text(policyLines.join("\n"));
  const message = new TextEncoder().encode(
    [TESCROW_SCHEMA, policyId, "0.0.11360799", "0.0.11360721", "1", "0.0.11345194", "testnonce1"].join("\n"),
  );
  const sigs = parties.slice(0, 2).map((p) => ({
    partyId: p.id,
    sig: ml_dsa65.sign(message, p.secretKey, { extraEntropy: false }),
    publicKey: p.publicKey,
  }));
  for (const s of sigs) {
    assert.equal(ml_dsa65.verify(s.sig, message, s.publicKey), true);
  }
  assert.equal(sigs.length, 2);
  assert.match(policyId, /^[0-9a-f]{96}$/);
});
