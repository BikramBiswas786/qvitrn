// Regression: letters opened once and were gone (the device key is wiped on open). Now an opened letter can be kept
// in a sealed letter store (scrypt passphrase, AES-256-GCM) and read again; the store holds no plaintext or file key.
import assert from "node:assert/strict";
import test from "node:test";
import { deliverSmtp } from "./smtp.mjs";
import { createAlias, createLetterStore, hostDirectory, publishAlias, readKeptLetter, receiveMail, sendMail } from "./post.mjs";

test("a kept letter re-reads with the passphrase; wrong passphrase, edits and replays are refused", () => {
  const ada = createAlias("ada-store");
  const bo = createAlias("bo-store");
  const card = publishAlias(bo.alias);
  const sender = publishAlias(ada.alias);
  const sent = sendMail(ada.alias, card.card, "kept-subject", "kept-body-qv");
  const hosted = hostDirectory([card.card, sender.card]);
  const dialogue = deliverSmtp(
    ["EHLO qvitrn.local", `MAIL FROM:<${ada.alias.id}@qvitrn.local>`, `RCPT TO:<${bo.alias.id}@qvitrn.local>`, "DATA", JSON.stringify(sent.letter), ".", "QUIT"],
    hosted.directory,
    hosted.trust,
    hosted.host,
  );
  assert.equal(dialogue.ok, true, dialogue.detail);
  const pass = "correct horse battery";
  assert.equal(createLetterStore("short").ok, false);
  const store = createLetterStore(pass).store;
  const wrongKeep = receiveMail(bo.alias, dialogue.letter, sender.card, bo.inbox, dialogue.receipt, hosted.trust, { store, passphrase: "wrong passphrase!" });
  assert.equal(wrongKeep.detail, "passphrase refused", "a wrong passphrase fails before the device key is wiped");
  const opened = receiveMail(bo.alias, dialogue.letter, sender.card, bo.inbox, dialogue.receipt, hosted.trust, { store, passphrase: pass });
  assert.equal(opened.ok, true, opened.detail);
  assert.equal(receiveMail(bo.alias, dialogue.letter, sender.card, bo.inbox, dialogue.receipt, hosted.trust).detail, "device key is not in this process");

  const file = JSON.stringify(opened.store);
  for (const secret of ["kept-subject", "kept-body-qv", bo.inbox.inboxSk, bo.alias.boxSk, pass]) assert.equal(file.includes(secret), false);
  const again = readKeptLetter(JSON.parse(file), pass, sent.letter.id);
  assert.deepEqual([again.ok, again.subject, again.body], [true, "kept-subject", "kept-body-qv"]);
  assert.equal(readKeptLetter(opened.store, "not the passphrase", sent.letter.id).detail, "passphrase refused");
  const moved = { ...opened.store, entries: opened.store.entries.map((/** @type {any} */ e) => ({ ...e, from: bo.alias.id })) };
  assert.equal(readKeptLetter(moved, pass, sent.letter.id).detail, "kept letter refused");
  const weakKdf = { ...opened.store, kdf: { ...opened.store.kdf, N: 2 } };
  assert.equal(readKeptLetter(weakKdf, pass, sent.letter.id).detail, "passphrase refused");
  assert.equal(readKeptLetter(opened.store, pass, "00".repeat(16)).detail, "letter not in store");
});
