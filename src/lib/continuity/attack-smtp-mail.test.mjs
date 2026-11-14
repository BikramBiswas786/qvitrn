import test from "node:test";
import assert from "node:assert/strict";
import { createAlias, hostDirectory, publishAlias, receiveMail, sendMail } from "./post.mjs";
import { deliverSmtp } from "./smtp.mjs";

// From /workspace/audit-nov14b/poc/final-mail.mjs: delivery without a receipt, an unlisted MAIL FROM,
// and DATA read after a 550 are now refused.
test("SMTP: 550 ends the session, MAIL FROM is bound to a sender card, a letter needs a delivery receipt", () => {
  const a = createAlias("ada-desk");
  const b = createAlias("bo-desk");
  const ac = publishAlias(a.alias).card;
  const bc = publishAlias(b.alias).card;
  const hosted = hostDirectory([bc, ac]);
  const s = sendMail(a.alias, bc, "quantum-note", "body-one");
  const full = ["EHLO x", `MAIL FROM:<${a.alias.id}@q>`, `RCPT TO:<${b.alias.id}@q>`, "DATA", JSON.stringify(s.letter), ".", "QUIT"];

  // S_receive_without_delivery: was true.
  const handed = receiveMail(b.alias, s.letter, ac, b.inbox);
  assert.equal(handed.ok, false);
  assert.equal(handed.detail, "delivery receipt required");

  // S_from_unauthenticated: an unlisted sender is a 550 and the session ends.
  const stranger = deliverSmtp(["EHLO x", "MAIL FROM:<ceo@bank.example>", ...full.slice(2)], hosted.directory, hosted.trust, hosted.host);
  assert.equal(stranger.ok, false);
  assert.equal(stranger.ended, true);
  assert.ok(!stranger.replies.includes("354 end with ."));

  // A listed sender that didn't sign the letter is refused.
  const swapped = deliverSmtp(["EHLO x", `MAIL FROM:<${b.alias.id}@q>`, ...full.slice(2)], hosted.directory, hosted.trust, hosted.host);
  assert.equal(swapped.detail, "MAIL FROM does not match the letter sender");

  // DATA after a 550 is never read.
  const after550 = deliverSmtp(["EHLO x", `MAIL FROM:<${a.alias.id}@q>`, "RCPT TO:<nobody@q>", "DATA", JSON.stringify(s.letter), ".", "QUIT"], hosted.directory, hosted.trust, hosted.host);
  assert.equal(after550.ok, false);
  assert.equal(after550.ended, true);
  assert.ok(!after550.replies.includes("354 end with .") && !after550.replies.includes("250 queued"));

  // A receipt from a host the reader doesn't pin is refused; a receipt for another letter is refused.
  const other = hostDirectory([bc, ac]);
  const foreign = deliverSmtp(full, other.directory, other.trust, other.host);
  assert.equal(foreign.ok, true);
  assert.equal(receiveMail(b.alias, s.letter, ac, b.inbox, foreign.receipt, hosted.trust).detail, "delivery keys are not pinned in your trust root");
  const s2 = sendMail(a.alias, bc, "second", "body-two");
  const d2 = deliverSmtp(["EHLO x", `MAIL FROM:<${a.alias.id}@q>`, `RCPT TO:<${b.alias.id}@q>`, "DATA", JSON.stringify(s2.letter), ".", "QUIT"], hosted.directory, hosted.trust, hosted.host);
  assert.equal(receiveMail(b.alias, s.letter, ac, b.inbox, d2.receipt, hosted.trust).detail, "delivery receipt does not match this letter");

  // The honest path opens once.
  const ok = deliverSmtp(full, hosted.directory, hosted.trust, hosted.host);
  assert.equal(ok.ok, true, ok.detail);
  const opened = receiveMail(b.alias, ok.letter, ac, b.inbox, ok.receipt, hosted.trust);
  assert.equal(opened.ok, true, opened.detail);
  assert.equal(opened.body, "body-one");
  assert.equal(receiveMail(b.alias, ok.letter, ac, b.inbox, ok.receipt, hosted.trust).detail, "device key is not in this process");
});
