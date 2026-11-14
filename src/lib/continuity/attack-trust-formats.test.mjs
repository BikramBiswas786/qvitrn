// @ts-nocheck
// Regression for audit H2/F1: a file signed with attacker keys must be refused by a verifier that
// holds its own trust root, even though the attacker's signatures are mathematically valid.
import assert from "node:assert/strict";
import test from "node:test";
import { dealCapsule, openCapsule } from "./capsule.mjs";
import { sealBatch, sealDispatch, verifyLine, verifyTicket, cutTicket, openSealed } from "./batchseal.mjs";
import { createTrustRoot, verifyTrustRoot, pinKeys } from "../trust/trust.mjs";

test("capsule share list signed by an attacker is refused (F1)", async () => {
  const mine = await dealCapsule();
  const theirs = await dealCapsule();
  const lines = [theirs.lines[0], theirs.lines[1], theirs.lines[3], theirs.lines[4]];
  assert.equal((await openCapsule(lines, theirs.pack, theirs.trust)).ok, true);
  const refused = await openCapsule(lines, theirs.pack, mine.trust);
  assert.equal(refused.ok, false);
  assert.match(refused.detail, /not pinned/);
  assert.equal((await openCapsule(lines, theirs.pack)).ok, false, "no trust root must refuse");
});

test("batch seal signed by an attacker is refused, public and sealed", () => {
  const lines = ["alpha line κ", "beta line κ"];
  const mine = sealBatch(lines);
  const theirs = sealBatch(lines);
  assert.equal(verifyLine(theirs.pack, lines[0], theirs.trust).ok, true);
  assert.equal(verifyLine(theirs.pack, lines[0], mine.trust).ok, false);
  assert.equal(verifyLine(theirs.pack, lines[0]).ok, false);
  const ticket = cutTicket(theirs.pack, lines[0], theirs.trust);
  assert.equal(verifyTicket(ticket.ticket, lines[0], mine.trust).ok, false);
  const sealedTheirs = sealDispatch(lines);
  assert.equal(openSealed(sealedTheirs.pack, sealedTheirs.recipient.secretKey, 0, mine.trust).ok, false);
});

test("trust root: wrong owner, edited pins, and re-signed by attacker are refused", () => {
  const made = createTrustRoot("t", []);
  assert.equal(verifyTrustRoot(made.root, made.trust.ownerFingerprint).ok, true);
  const grown = pinKeys(made.root, made.secret, [{ purpose: "p", algorithm: "x", publicKey: new Uint8Array([1, 2, 3]) }]);
  assert.equal(verifyTrustRoot(grown, made.trust.ownerFingerprint).ok, true);
  const edited = structuredClone(grown);
  edited.pins[0].fingerprint = "sha384:00";
  assert.equal(verifyTrustRoot(edited, made.trust.ownerFingerprint).ok, false);
  const attacker = createTrustRoot("t", []);
  const swapped = pinKeys(attacker.root, attacker.secret, grown.pins.map(() => ({ purpose: "p", algorithm: "x", publicKey: new Uint8Array([9]) })));
  assert.equal(verifyTrustRoot(swapped, made.trust.ownerFingerprint).ok, false);
  assert.equal(verifyTrustRoot(made.root, null).ok, false);
});

test("folio, desk, slip desk, credential issuer, and alias directory refuse attacker keys", async () => {
  const { dealFolio, verifyFolio } = await import("./folio.mjs");
  const { dealDesk4, openMail } = await import("./desk4.mjs");
  const { dealSlipDesk, cutSlipTicket, verifySlipTicket } = await import("./slipdesk.mjs");
  const { issueCredential, createHolder, createVerifier, issueChallenge, present, acceptPresentation } = await import("./identity.mjs");
  const { createAlias, publishAlias, hostDirectory } = await import("./post.mjs");
  const { deliverSmtp } = await import("./smtp.mjs");

  const contacts = [{ name: "Ada kappa", handle: "ada-handle-kappa" }, { name: "Bo kappa", handle: "bo-handle-kappa" }];
  const slot = { when: "2026-11-20T09:00:00Z", subject: "subject kappa" };
  const file = { name: "note", body: "body kappa-3" };
  const mineF = await dealFolio(contacts, slot, file);
  const theirsF = await dealFolio(contacts, slot, file);
  assert.equal(verifyFolio(theirsF.pack, theirsF.trust).ok, true);
  assert.equal(verifyFolio(theirsF.pack, mineF.trust).ok, false);

  const now = Date.now();
  const input = { mailSubject: "packet-qv", eventSubjects: ["a-room", "b-room"], aliases: { active: "desk-main", spare: "spare-box", retired: "old-box" }, now };
  const mineD = await dealDesk4(input);
  const theirsD = await dealDesk4(input);
  assert.equal(openMail(theirsD.pack, theirsD.mailSecret, [], now, theirsD.trust).ok, true);
  assert.equal(openMail(theirsD.pack, theirsD.mailSecret, [], now, mineD.trust).ok, false);

  const mineS = await dealSlipDesk("note-mine-kappa");
  const theirsS = await dealSlipDesk("note-theirs-kappa");
  const ticket = cutSlipTicket(theirsS.pack, 1, theirsS.trust);
  assert.equal(verifySlipTicket(ticket.ticket, theirsS.trust).ok, true);
  assert.equal(verifySlipTicket(ticket.ticket, mineS.trust).ok, false);

  // F6: a self-issued credential (holder mints their own issuer) is refused by a verifier pinned to the real issuer.
  const holder = createHolder();
  const real = issueCredential({ desk: "recovery-desk", handle: "h-kappa" }, holder.publicKey);
  const forged = issueCredential({ desk: "admin-desk", handle: "h-kappa" }, holder.publicKey);
  const made = createVerifier("verifier-trust");
  const challenged = issueChallenge(made.verifier);
  const shown = present({ credential: forged.credential, holderSecret: holder.secretKey }, ["desk"], challenged.challenge, made.verifier.id, now, challenged.ticketPk, forged.trust);
  assert.equal(shown.ok, true);
  const refused = acceptPresentation(challenged.verifier, shown.presentation, now + 1000, challenged.head, real.trust);
  assert.equal(refused.ok, false);
  assert.match(refused.detail, /not pinned/);

  // Alias directory: an attacker-hosted directory (or unsigned file) is refused.
  const bo = createAlias("bo-desk");
  const ada = createAlias("ada-desk");
  const card = publishAlias(bo.alias);
  const adaCard = publishAlias(ada.alias);
  const mineDir = hostDirectory([card.card, adaCard.card]);
  const theirsDir = hostDirectory([card.card, adaCard.card]);
  const { sendMail } = await import("./post.mjs");
  const letter = sendMail(ada.alias, card.card, "dir-check", "dir-body").letter;
  const lines = ["EHLO qvitrn.local", `MAIL FROM:<${ada.alias.id}@qvitrn.local>`, `RCPT TO:<${bo.alias.id}@qvitrn.local>`, "DATA", JSON.stringify(letter), ".", "QUIT"];
  assert.equal(deliverSmtp(lines, theirsDir.directory, mineDir.trust, mineDir.host).ok, false);
  assert.equal(deliverSmtp(lines, { type: "qv-alias-directory@1", cards: [card.card, adaCard.card] }, mineDir.trust, mineDir.host).detail, "directory is not signed");
  assert.equal(deliverSmtp(lines, mineDir.directory, mineDir.trust, mineDir.host).ok, true);
});
