import assert from "node:assert/strict";
import test from "node:test";
import { feldmanSelfCheck, rehearseLattice, sealNote, openNote, recoverNote } from "./lattice.mjs";

test("Feldman rejects a corrupted share before combine", () => {
  const math = feldmanSelfCheck();
  assert.equal(math.ok, true);
  assert.equal(math.badRejected, true);
  assert.equal(math.commitmentBindsSecret, true);
});

test("lattice rehearsal: two-level hybrid recovery, claimant binding, settlement", () => {
  const report = rehearseLattice("lattice-canary");
  assert.equal(report.ok, true, JSON.stringify(report.steps));
  assert.equal(report.steps.length, 12);
  assert.ok((report.ms ?? 0) > 0);
});

test("qv-vault@4 opens with the holder and with two groups, and is not hybridAesKey", () => {
  const sealed = sealNote("vault-canary");
  assert.equal(sealed.ok, true);
  assert.equal(sealed.vault.hybridAesKey, false);
  assert.equal(sealed.vault.type, "qv-vault@4");
  assert.equal(JSON.stringify(sealed.vault).includes("hybridAesKey"), true);
  assert.equal(JSON.stringify(sealed.vault).includes(sealed.holder.secretKeyB64), false);
  const opened = openNote(sealed.vault, sealed.holder, sealed.trust);
  assert.equal(opened.ok, true);
  assert.equal(opened.plaintext, "vault-canary");
  const groups = recoverNote(sealed.vault, sealed.members, [
    { groupId: "devices", memberIndex: 1 },
    { groupId: "offline", memberIndex: 1 },
  ], sealed.trust);
  assert.equal(groups.ok, true);
  assert.equal(groups.plaintext, "vault-canary");
  const alone = recoverNote(sealed.vault, sealed.members, [{ groupId: "offline", memberIndex: 1 }], sealed.trust);
  assert.equal(alone.ok, false);
});
