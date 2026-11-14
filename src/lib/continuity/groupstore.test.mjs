// Regression: qv-vault@4 member secrets lived only in tab memory, so group recovery could not survive a reload.
// Now they can be sealed under a passphrase into a record with no plaintext secret, then reopened and used.
import assert from "node:assert/strict";
import test from "node:test";
import { recoverNote, sealNote } from "./lattice.mjs";
import { openGroups, sealGroups } from "./groupstore.mjs";

test("recovery groups survive a reload as a sealed record; no plaintext secret; edits and wrong passphrases refused", () => {
  const sealed = sealNote("group store canary note");
  assert.equal(sealed.ok, true);
  const pass = "reload passphrase 1";
  assert.equal(sealGroups({ vault: sealed.vault, members: sealed.members, trust: sealed.trust }, "short").ok, false);
  const made = sealGroups({ vault: sealed.vault, members: sealed.members, trust: sealed.trust }, pass);
  assert.equal(made.ok, true);
  const stored = JSON.stringify(made.record); // what goes into IndexedDB
  for (const m of sealed.members) assert.equal(stored.includes(m.secretKeyB64), false);
  assert.equal(stored.includes(sealed.holder.secretKeyB64), false);
  assert.equal(stored.includes("canary"), false);
  assert.equal(stored.includes(pass), false);

  const back = openGroups(JSON.parse(stored), pass); // after reload
  assert.equal(back.ok, true, back.detail);
  const selection = [{ groupId: "devices", memberIndex: 1 }, { groupId: "custodians", memberIndex: 1 }, { groupId: "custodians", memberIndex: 2 }];
  const opened = recoverNote(back.groups.vault, back.groups.members, selection, back.groups.trust);
  assert.equal(opened.ok, true, opened.detail);
  assert.equal(opened.plaintext, "group store canary note");

  assert.equal(openGroups(made.record, "wrong passphrase").ok, false);
  assert.equal(openGroups({ ...made.record, vaultDigest: "sha384:00" }, pass).ok, false);
  assert.equal(openGroups({ ...made.record, kdf: { ...made.record.kdf, N: 1024 } }, pass).ok, false);
  const c = made.record.cipher;
  assert.equal(openGroups({ ...made.record, cipher: (c[0] === "A" ? "B" : "A") + c.slice(1) }, pass).ok, false);
});
