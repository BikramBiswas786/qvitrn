import assert from "node:assert/strict";
import test from "node:test";
import { createLattice, hybridSelfCheck, openHolder, openNote, recoverNote, rehearseLattice, sealNote, verifyLattice } from "./lattice.mjs";

test("either hybrid half fails closed, and the share hash is inside the signed pack", () => {
  const hybrid = hybridSelfCheck();
  assert.equal(hybrid.ok, true, JSON.stringify(hybrid));
  const sealed = createLattice("bind-canary");
  assert.equal(sealed.ok, true);
  assert.equal(sealed.publicPack.envelope.algorithms.hybrid, "qv-triple-hybrid@1");
  assert.ok(sealed.publicPack.envelope.shares.every(/** @param {any} [share] */ (share) => typeof share.shareHash === "string" && share.shareHash.startsWith("sha384:")));
  const flipped = structuredClone(sealed.publicPack);
  const hash = flipped.envelope.shares[0].shareHash;
  const last = hash.at(-1);
  flipped.envelope.shares[0].shareHash = `${hash.slice(0, -1)}${last === "a" ? "b" : "a"}`;
  assert.notEqual(flipped.envelope.shares[0].shareHash, sealed.publicPack.envelope.shares[0].shareHash);
  assert.equal(verifyLattice(flipped, sealed.trust).ok, false);
  const downgraded = structuredClone(sealed.publicPack);
  downgraded.envelope.type = "qv-lattice@1";
  assert.equal(verifyLattice(downgraded, sealed.trust).ok, false);
  const opened = openHolder(sealed.publicPack, sealed.holder, sealed.trust);
  assert.equal(opened.plaintext, "bind-canary");
});

test("stress: random files, failed groups, and a time budget", () => {
  const samples = ["a", "κβ", "line\nbreak", "quote\"", " ", "0".repeat(8000)];
  const sealTimes = [];
  const openTimes = [];
  for (const plaintext of samples) {
    const t0 = performance.now();
    const sealed = sealNote(plaintext);
    sealTimes.push(performance.now() - t0);
    assert.equal(sealed.ok, true, plaintext);
    assert.equal(sealed.vault.type, "qv-vault@4");
    assert.equal(JSON.stringify(sealed.vault).includes(sealed.holder.secretKeyB64), false);
    const t1 = performance.now();
    const opened = openNote(sealed.vault, sealed.holder, sealed.trust);
    openTimes.push(performance.now() - t1);
    assert.equal(opened.ok, true);
    assert.equal(opened.plaintext, plaintext);
    const wrong = { ...sealed.holder, secretKeyB64: sealed.members[0].secretKeyB64 };
    assert.equal(openNote(sealed.vault, wrong, sealed.trust).ok, false);
    assert.equal(recoverNote(sealed.vault, sealed.members, [{ groupId: "devices", memberIndex: 1 }], sealed.trust).ok, false);
    assert.equal(recoverNote(sealed.vault, sealed.members, [{ groupId: "custodians", memberIndex: 1 }], sealed.trust).ok, false);
    const pair = recoverNote(sealed.vault, sealed.members, [
      { groupId: "devices", memberIndex: 2 },
      { groupId: "offline", memberIndex: 1 },
    ], sealed.trust);
    assert.equal(pair.ok, true);
    assert.equal(pair.plaintext, plaintext);
  }
  const worstSeal = Math.max(...sealTimes);
  const worstOpen = Math.max(...openTimes);
  assert.ok(worstSeal < 8000, `slowest seal ${worstSeal.toFixed(0)} ms`);
  assert.ok(worstOpen < 2500, `slowest open ${worstOpen.toFixed(0)} ms`);
  const report = rehearseLattice("stress-canary-ζ");
  assert.equal(report.ok, true, JSON.stringify(report.steps?.filter(/** @param {any} [step] */ (step) => !step.ok)));
  assert.ok((report.ms ?? Infinity) < 20000, `rehearsal ${report.ms} ms`);
});
