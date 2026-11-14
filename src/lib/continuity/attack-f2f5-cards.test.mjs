// @ts-nocheck
// Regression for audit F2-F5 (PoCs 9d-claims.mjs, mitm9d.mjs, final-mail.mjs):
// F2 unsigned retire card, F3 card id not bound to keys (MITM), F4 spoofed sender with no card,
// F5 calendar organizer not bound to its signing key.
import assert from "node:assert/strict";
import test from "node:test";
import { deliverSmtp } from "./smtp.mjs";
import { hostDirectory, createAlias, mergeAliasCards, mergeCalendars, publishAlias, receiveMail, retireAlias, sendMail, signEvent, syncMailbox } from "./post.mjs";

test("F2-F5: alias cards are signed and key-bound, senders and organizers are bound to cards", () => {
  const ada = createAlias("ada-desk");
  const bo = createAlias("bo-desk");
  const eve = createAlias("eve-desk");
  const adaCard = publishAlias(ada.alias).card;
  const boCard = publishAlias(bo.alias).card;
  const eveCard = publishAlias(eve.alias).card;

  // F2: anyone can flip state to "retired" on a copy; the signature no longer matches.
  const fakeRetired = { ...boCard, state: "retired" };
  const merged = mergeAliasCards([boCard], [fakeRetired]);
  assert.equal(merged.ok, false);
  // A retire card signed by the alias itself still wins.
  const realRetire = retireAlias(createAlias("cy-desk").alias);
  assert.equal(realRetire.ok, true);

  // F3: a card that carries Eve's keys under Bo's id is refused before anything is sealed to it.
  const mitm = { ...eveCard, id: boCard.id, label: "bo-desk" };
  assert.equal(sendMail(ada.alias, mitm, "for-bo-only", "secret body").ok, false);
  const resigned = publishAlias({ ...eve.alias, id: boCard.id }).card;
  assert.equal(sendMail(ada.alias, resigned ?? mitm, "for-bo-only", "secret body").ok, false, "re-signed card with a borrowed id must fail the id hash");

  // F4: Eve claims to be Ada. Without a card: refused. With Ada's real card: key mismatch, refused.
  const spoof = sendMail({ ...eve.alias, id: adaCard.id }, boCard, "from-ada-really", "trust me");
  assert.equal(spoof.ok, true);
  assert.equal(receiveMail(bo.alias, spoof.letter, undefined, bo.inbox).detail, "sender card required");
  assert.equal(receiveMail(bo.alias, spoof.letter, adaCard, bo.inbox).ok, false);
  assert.equal(receiveMail(bo.alias, spoof.letter, eveCard, bo.inbox).ok, false, "Eve's own card does not match the claimed sender id");
  assert.equal(syncMailbox([spoof.letter], [], [adaCard, eveCard]).ok, false, "sync refuses a spoofed sender too");
  assert.equal(syncMailbox([spoof.letter], []).ok, false, "sync without a card book refuses");

  // F5: an event signed by Eve but naming Ada as organizer is refused.
  const ev = signEvent({ ...eve.alias, id: adaCard.id }, "2026-11-20T09:00:00.000Z", 30);
  assert.equal(mergeCalendars([ev.event], [], [adaCard, eveCard]).ok, false);
  assert.equal(mergeCalendars([ev.event], []).ok, false, "no card book: refused");
  const real = signEvent(ada.alias, "2026-11-20T09:00:00.000Z", 30);
  assert.equal(mergeCalendars([real.event], [], [adaCard]).ok, true);

  // Honest letter with the real sender card opens.
  const honest = sendMail(ada.alias, boCard, "hello-qv", "body-qv");
  const hosted = hostDirectory([boCard, adaCard]);
  const delivered = deliverSmtp(["EHLO qvitrn.local", `MAIL FROM:<${adaCard.id}@qvitrn.local>`, `RCPT TO:<${boCard.id}@qvitrn.local>`, "DATA", JSON.stringify(honest.letter), ".", "QUIT"], hosted.directory, hosted.trust, hosted.host);
  assert.equal(delivered.ok, true, delivered.detail);
  const opened = receiveMail(bo.alias, honest.letter, adaCard, bo.inbox, delivered.receipt, hosted.trust);
  assert.equal(opened.ok, true, opened.detail);
});
