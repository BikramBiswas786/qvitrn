import assert from "node:assert/strict";
import test from "node:test";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import {
  assertNoDuplicateKeys,
  authorizeOnSession,
  canonical,
  compromise,
  corruptShare,
  createSession,
  currentEnvelope,
  legacyLostKey,
  openWithPrimary,
  recoverWithReleases,
  releaseShare,
  rehearse,
  exportProfileKits,
  guardianReleaseFromKit,
  claimantOpenFromPack,
  rehearseProfiles,
  rehearseFileExchange,
  rehearseSeparated,
  rotateRecipient,
  toPublicBundle,
  verifyBundle,
} from "./envelope.mjs";

test("separated guardian keygens open from public cards only", async () => {
  const report = await rehearseSeparated("separated-canary");
  for (const step of report.steps) assert.equal(step.ok, true, `${step.id} ${step.actual}`);
  assert.equal(report.paidPilot, false);
  assert.equal(report.provenIndependentDevices, false);
  assert.equal(report.gates.find((gate) => gate.id === "separated-keygen")?.result, "PASS");
  assert.equal(report.gates.find((gate) => gate.id === "multi-device-ceremony")?.result, "UNKNOWN");
  assert.equal(report.gates.find((gate) => gate.id === "real-world-validation")?.result, "UNKNOWN");
});

test("file handoff moves only public cards and releases", async () => {
  const report = await rehearseFileExchange("file-exchange-canary");
  for (const step of report.steps) assert.equal(step.ok, true, `${step.id} ${step.actual}`);
  assert.equal(report.paidPilot, false);
  assert.equal(report.provenIndependentDevices, false);
  assert.equal(report.ceremony, "SERIALIZED_HANDOFF_ONE_PROCESS");
  assert.equal(report.gates.find((gate) => gate.id === "file-exchange-handoff")?.result, "PASS");
  assert.equal(report.gates.find((gate) => gate.id === "multi-device-ceremony")?.result, "UNKNOWN");
});

test("profile kits open with two artifacts and do not claim three devices", async () => {
  const report = await rehearseProfiles("profile-canary");
  for (const step of report.steps) assert.equal(step.ok, true, `${step.id} ${step.actual}`);
  assert.equal(report.provenIndependentDevices, false);
  assert.equal(report.gates.find((gate) => gate.id === "multi-device-ceremony")?.result, "UNKNOWN");
  assert.equal(report.gates.find((gate) => gate.id === "real-world-validation")?.result, "UNKNOWN");
  assert.equal(report.gates.find((gate) => gate.id === "profile-artifact-exchange")?.result, "PASS");
});

test("synthetic continuity rehearsal", async () => {
  const report = await rehearse("synthetic-canary-qvitrn");
  assert.equal(report.liveProvider, false);
  assert.equal(report.network, false);
  for (const step of report.steps) assert.equal(step.ok, true, `${step.id} ${step.actual}`);
  assert.equal(report.gates.find((gate) => gate.id === "real-world-validation")?.result, "UNKNOWN");
  assert.equal(report.bundle.envelope.liveProvider, false);
  assert.equal(report.verified.checks.external_proof_unavailable, true);
  assert.equal(report.bundle.envelope.dualSignature, "SIMULATED_DUAL_SIGNATURE");
});

test("one share, a bad share, and a swapped file release fail closed", async () => {
  const session = await createSession("file-a");
  const other = await createSession("file-b");
  const claimant = ml_kem768.keygen();
  const auth = authorizeOnSession(session, claimant.publicKey);
  assert.equal(auth.ok, true);
  assert.equal(releaseShare(session, 1, claimant.publicKey).ok, false);
  const attacker = ml_kem768.keygen();
  assert.equal(releaseShare(session, 1, attacker.publicKey, auth.auth).ok, false);
  const alone = releaseShare(session, 1, claimant.publicKey, auth.auth);
  assert.equal((await recoverWithReleases(session, [alone], claimant.secretKey)).ok, false);
  const second = releaseShare(session, 2, claimant.publicKey, auth.auth);
  const opened = await recoverWithReleases(session, [alone, second], claimant.secretKey);
  assert.equal(opened.ok, true);
  assert.equal(opened.plaintext, "file-a");
  const corrupted = corruptShare(second);
  assert.equal((await recoverWithReleases(session, [alone, corrupted], claimant.secretKey)).ok, false);
  const foreignAuth = authorizeOnSession(other, claimant.publicKey);
  const foreign = releaseShare(other, 2, claimant.publicKey, foreignAuth.auth);
  assert.equal((await recoverWithReleases(session, [alone, foreign], claimant.secretKey)).ok, false);
  session.guardians[2].state = "REVOKED";
  currentEnvelope(session).shares[2].state = "REVOKED";
  assert.equal(releaseShare(session, 3, claimant.publicKey, auth.auth).ok, false);
});

test("rotation keeps ciphertext and compromise does not pretend a rewrap is enough", async () => {
  const session = await createSession("rotate-me");
  const before = session.packageDigest;
  const bytes = session.ciphertext.slice();
  const rotated = await rotateRecipient(session);
  assert.equal(rotated.ciphertextUnchanged, true);
  assert.equal(session.packageDigest, before);
  assert.deepEqual(session.ciphertext, bytes);
  assert.equal(openWithPrimary(session).ok, true);
  session.primaryDisabled = true;
  assert.equal(openWithPrimary(session).ok, false);
  session.primaryDisabled = false;
  const broken = await compromise(session);
  assert.equal(broken.oldCopyStillDecryptable, true);
  assert.notEqual(broken.newDigest, broken.oldDigest);
  assert.match(broken.detail, /cannot be recalled/);
});

test("verifier rejects a missing signature, a swapped signature, and a downgrade", async () => {
  const session = await createSession("signed");
  const bundle = toPublicBundle(session);
  assert.equal(verifyBundle(bundle).ok, true);
  const missing = structuredClone(bundle);
  delete missing.envelope.signatures.slhDsa;
  assert.equal(verifyBundle(missing).ok, false);
  const other = toPublicBundle(await createSession("other"));
  const swapped = structuredClone(bundle);
  swapped.envelope.signatures.mlDsa65 = other.envelope.signatures.mlDsa65;
  assert.equal(verifyBundle(swapped).ok, false);
  const downgraded = structuredClone(bundle);
  downgraded.envelope.signatures.slhDsa.algorithm = "none";
  assert.equal(verifyBundle(downgraded).ok, false);
  const mutated = structuredClone(bundle);
  mutated.envelope.vaultId = "changed";
  assert.equal(verifyBundle(mutated).ok, false);
});

test("duplicate keys and a lost legacy file are refused", () => {
  assert.throws(() => assertNoDuplicateKeys('{"a":1,"a":2}'), /duplicate key/);
  assert.equal(canonical({ b: 1, a: 2 }), canonical({ a: 2, b: 1 }));
  const lost = legacyLostKey();
  assert.equal(lost.recoverable, false);
  assert.match(lost.detail, /anchor does not restore/);
});
