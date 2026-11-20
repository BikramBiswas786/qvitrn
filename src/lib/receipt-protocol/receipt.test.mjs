// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";
import { canonicalize, strictParse } from "./jcs.mjs";
import { createReceipt, fileDigest, useCryptoReaderForTest, verifyReceipt } from "./receipt.mjs";

function roundTrip(input) {
  const receipt = createReceipt(input);
  const verdict = verifyReceipt(JSON.stringify(receipt), { now: 1_700_000_000 });
  assert.equal(verdict.verdict, "PASS", verdict.failures.join("; "));
  return receipt;
}

test("midnight epoch profile signs and verifies both families", () => {
  const receipt = roundTrip({
    profile: "qvitrn-midnight-epoch@1",
    kind: "statement",
    message: "a stranger can check this",
    subject: { text: "a stranger can check this" },
  });
  assert.equal(receipt.signatures.length, 2);
  assert.deepEqual(receipt.signatures.map((item) => item.algorithm).sort(), ["ML-DSA-65", "SLH-DSA-SHA2-128s"]);
});

test("a different kind does not verify under the same signatures", () => {
  const receipt = createReceipt({
    profile: "qvitrn-midnight-epoch@1",
    kind: "statement",
    message: "same words",
    subject: { text: "same words" },
  });
  const swapped = { ...receipt, kind: "file", subject: { digest: "ab".repeat(32), bindName: false, bindMedia: false, name: "", mediaType: "" } };
  const verdict = verifyReceipt(swapped);
  assert.equal(verdict.verdict, "FAIL");
});

test("duplicate keys are rejected", () => {
  const verdict = verifyReceipt('{"version":"qvitrn-receipt@1","version":"other"}');
  assert.equal(verdict.verdict, "FAIL");
  assert.ok(verdict.failures.some((line) => line.startsWith("duplicate-key")));
});

test("unknown field, stripped signature, swapped key, and reordered signatures", () => {
  const receipt = createReceipt({
    profile: "qvitrn-classic@1",
    kind: "statement",
    message: "classic",
    subject: { text: "classic" },
  });
  const extra = verifyReceipt({ ...receipt, surprise: true });
  assert.ok(extra.failures.some((line) => line.includes("unknown-field")));

  const stripped = verifyReceipt({ ...receipt, signatures: [] });
  assert.equal(stripped.verdict, "FAIL");
  assert.ok(stripped.failures.some((line) => line.startsWith("missing-signature")));

  const [sig] = receipt.signatures;
  const swapped = verifyReceipt({
    ...receipt,
    signatures: [{ ...sig, publicKey: receipt.signatures[0].publicKey.replace(/A/g, "B").padEnd(sig.publicKey.length, "A").slice(0, sig.publicKey.length) }],
  });
  assert.equal(swapped.verdict, "FAIL");

  const dual = createReceipt({
    profile: "qvitrn-midnight-epoch@1",
    kind: "statement",
    message: "order",
    subject: { text: "order" },
  });
  const flipped = verifyReceipt({ ...dual, signatures: [...dual.signatures].reverse() });
  assert.equal(flipped.verdict, "PASS", flipped.failures.join("; "));
});

test("profile substitution fails", () => {
  const receipt = createReceipt({
    profile: "qvitrn-midnight-epoch@1",
    kind: "statement",
    message: "profile",
    subject: { text: "profile" },
  });
  const verdict = verifyReceipt({ ...receipt, profile: "qvitrn-classic@1" });
  assert.equal(verdict.verdict, "FAIL");
});

test("canonical bytes ignore key order and reject fractions", () => {
  assert.equal(canonicalize({ b: 1, a: 2 }), '{"a":2,"b":1}');
  assert.equal(canonicalize({ text: "café ✅" }), canonicalize({ text: "café ✅" }));
  assert.throws(() => canonicalize({ n: 1.5 }));
  assert.throws(() => strictParse('{"n":1.0}'));
  assert.throws(() => strictParse('{"n":01}'));
});

test("expiry uses the supplied clock and a five-minute skew", () => {
  const receipt = createReceipt({
    profile: "qvitrn-classic@1",
    kind: "statement",
    message: "time",
    subject: { text: "time" },
    notBefore: 1_000,
    notAfter: 2_000,
  });
  assert.equal(verifyReceipt(receipt, { now: 1_500, skewSeconds: 300 }).statuses.expiry, "valid");
  assert.equal(verifyReceipt(receipt, { now: 2_000, skewSeconds: 300 }).statuses.expiry, "valid");
  assert.equal(verifyReceipt(receipt, { now: 2_301, skewSeconds: 300 }).statuses.expiry, "expired");
  assert.equal(verifyReceipt(receipt, { now: 699, skewSeconds: 300 }).statuses.expiry, "not-yet-valid");
});

test("file digest and AI provenance stay separate from the signature pass", () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const digest = fileDigest(bytes);
  const receipt = createReceipt({
    profile: "qvitrn-classic@1",
    kind: "file",
    message: "bytes only",
    subject: { digest, bindName: false, bindMedia: false, name: "", mediaType: "" },
  });
  const verdict = verifyReceipt(receipt);
  assert.equal(verdict.verdict, "PASS");
  assert.notEqual(fileDigest(new Uint8Array([1, 2, 3, 5])), digest);

  const ai = createReceipt({
    profile: "qvitrn-classic@1",
    kind: "ai-approval",
    message: "approved output",
    subject: { promptDigest: digest, modelId: "local-demo", outputDigest: digest },
  });
  const aiVerdict = verifyReceipt(ai);
  assert.equal(aiVerdict.verdict, "PASS");
  assert.equal(aiVerdict.statuses.aiProvenance, "not-established");
  assert.equal(aiVerdict.identity, "unknown");
});

test("signing fails closed when the CSPRNG is missing", () => {
  useCryptoReaderForTest(() => undefined);
  try {
    assert.throws(
      () => createReceipt({ profile: "qvitrn-classic@1", kind: "statement", message: "x", subject: { text: "x" } }),
      /CSPRNG unavailable/,
    );
  } finally {
    useCryptoReaderForTest(null);
  }
});

test("one tampered signature byte fails the whole receipt", () => {
  const receipt = createReceipt({
    profile: "qvitrn-classic@1",
    kind: "key-rotation",
    message: "this new key replaces the old one",
    subject: { oldKeyId: "ab".repeat(32), algorithm: "ML-DSA-65", newPublicKey: "cd".repeat(16), note: "not a production ceremony" },
  });
  const sig = receipt.signatures[0].signature;
  const tampered = `${sig.slice(0, -4)}AAAA`;
  const verdict = verifyReceipt({ ...receipt, signatures: [{ ...receipt.signatures[0], signature: tampered }] });
  assert.equal(verdict.verdict, "FAIL");
});
