import assert from "node:assert/strict";
import test from "node:test";
import {
  batchCost,
  cutSealedTicket,
  cutTicket,
  openSealed,
  openSealedTicket,
  openWithForeignKey,
  sealBatch,
  sealDispatch,
  verifyLine,
  verifyTicket,
} from "./batchseal.mjs";

test("one category-5 signature covers every public line and a tampered line fails", () => {
  const lines = Array.from({ length: 32 }, (_, index) => `exhibit ${index} κ`);
  const sealed = sealBatch(lines);
  assert.equal(sealed.ok, true, sealed.detail);
  assert.equal(sealed.pack.statement.merkle, "SHA-512-sorted-pair");
  assert.match(sealed.pack.statement.root, /^[0-9a-f]{128}$/);
  assert.ok(sealed.ms < 8000, `seal ${sealed.ms} ms`);
  const body = JSON.stringify(sealed.pack);
  assert.equal(body.includes("exhibit 0 κ"), false);
  const started = Date.now();
  for (const line of lines) {
    const checked = verifyLine(sealed.pack, line, sealed.trust);
    assert.equal(checked.ok, true, checked.detail);
  }
  const verifyMs = Date.now() - started;
  assert.ok(verifyMs < 4000, `verify 32 ${verifyMs} ms`);
  assert.equal(verifyLine(sealed.pack, "exhibit 0 κ ", sealed.trust).ok, false);
  const flipped = structuredClone(sealed.pack);
  flipped.leaves[3].proof = [...(flipped.leaves[4].proof ?? [])];
  assert.equal(verifyLine(flipped, lines[3], sealed.trust).ok, false);
  const downgraded = structuredClone(sealed.pack);
  downgraded.signatures.mlDsa87.algorithm = "ML-DSA-65";
  assert.equal(verifyLine(downgraded, lines[0], sealed.trust).ok, false);
  const hashed = structuredClone(sealed.pack);
  hashed.statement.merkle = "SHA-384-sorted-pair";
  assert.equal(verifyLine(hashed, lines[0], sealed.trust).ok, false);
  const classical = structuredClone(sealed.pack);
  delete classical.signatures.slhDsa;
  assert.equal(verifyLine(classical, lines[0], sealed.trust).ok, false);
  const retired = structuredClone(sealed.pack);
  retired.type = "qv-batch-seal@1";
  retired.statement.type = "qv-batch-seal@1";
  assert.equal(verifyLine(retired, lines[0], sealed.trust).ok, false);
  const cost = batchCost(sealed.pack);
  assert.equal(cost.count, 32);
  assert.ok(cost.perLineChars * 32 < cost.separateSlhChars, JSON.stringify(cost));
  assert.equal(sealBatch(["only-one"]).ok, false);
  assert.equal(sealBatch(["same", "same"]).ok, false);
  const odd = sealBatch(["one κ", "two κ", "three κ"]);
  assert.equal(odd.ok, true, odd.detail);
  assert.equal(verifyLine(odd.pack, "two κ", odd.trust).ok, true);
  const ticket = cutTicket(odd.pack, "one κ", odd.trust);
  assert.equal(ticket.ok, true, ticket.detail);
  assert.equal(verifyTicket(ticket.ticket, "one κ", odd.trust).ok, true);
  assert.equal(verifyTicket(ticket.ticket, "two κ", odd.trust).ok, false);
  const ticketBody = JSON.stringify(ticket.ticket);
  assert.equal(ticketBody.includes("two κ"), false);
  assert.equal(ticketBody.includes("three κ"), false);
});

test("sealed dispatch hides the lines, refuses another key, and a ticket omits the rest", () => {
  const lines = ["alpha secret κ-line", "beta secret κ-line", "gamma secret κ-line", "delta secret κ-line"];
  const sealed = sealDispatch(lines);
  assert.equal(sealed.ok, true, sealed.detail);
  assert.ok(sealed.ms < 8000, `dispatch ${sealed.ms} ms`);
  const body = JSON.stringify(sealed.pack);
  for (const line of lines) assert.equal(body.includes(line), false, line);
  assert.equal(body.includes(sealed.recipient.secretKey.slice(0, 24)), false);
  const opened = openSealed(sealed.pack, sealed.recipient.secretKey, 0, sealed.trust);
  assert.equal(opened.ok, true, opened.detail);
  assert.equal(opened.plaintext, lines[0]);
  const refused = openWithForeignKey(sealed.pack, sealed.trust);
  assert.equal(refused.ok, false);
  assert.match(refused.detail, /wrong key refused/);
  const flipped = structuredClone(sealed.pack);
  const cipher = Buffer.from(flipped.leaves[1].cipher, "base64");
  cipher[cipher.length - 1] ^= 0xff;
  flipped.leaves[1].cipher = cipher.toString("base64");
  assert.equal(openSealed(flipped, sealed.recipient.secretKey, 1, sealed.trust).ok, false);
  const kem = Buffer.from(structuredClone(sealed.pack).leaves[2].kem, "base64");
  const half = structuredClone(sealed.pack);
  kem[0] ^= 0xff;
  half.leaves[2].kem = kem.toString("base64");
  assert.equal(openSealed(half, sealed.recipient.secretKey, 2, sealed.trust).ok, false);
  const moved = structuredClone(sealed.pack);
  moved.statement.recipient = `sha512:${"ab".repeat(64)}`;
  assert.equal(openSealed(moved, sealed.recipient.secretKey, 0, sealed.trust).ok, false);
  const ticket = cutSealedTicket(sealed.pack, 0, sealed.trust);
  assert.equal(ticket.ok, true, ticket.detail);
  const ticketBody = JSON.stringify(ticket.ticket);
  assert.equal(ticketBody.includes(sealed.pack.leaves[1].kem), false);
  assert.equal(ticketBody.includes(lines[1]), false);
  const fromTicket = openSealedTicket(ticket.ticket, sealed.recipient.secretKey, sealed.trust);
  assert.equal(fromTicket.ok, true, fromTicket.detail);
  assert.equal(fromTicket.plaintext, lines[0]);
  assert.equal(verifyLine(sealed.pack, lines[0], sealed.trust).ok, false);
});
