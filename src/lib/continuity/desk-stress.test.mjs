import { gcm } from "@noble/ciphers/aes.js";
import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "@noble/hashes/utils.js";
import {
  cutTicket,
  openSealed,
  openWithForeignKey,
  sealBatch,
  sealDispatch,
  verifyLine,
  verifyTicket,
} from "./batchseal.mjs";
import { checkFresh, dealFolio, elidedCard, freshAnswer, openSubject, revealField, verifyFolio } from "./folio.mjs";
import { hybridEncapsulate, hybridKeygen, hybridSelfCheck } from "./hybrid3.mjs";
import {
  agentPermit,
  answerHold,
  checkHold,
  mintAlias,
  oneFrame,
  openAlias,
  openAsAgent,
  readFrame,
  retireAlias,
  sealAlias,
} from "./servicedesk.mjs";
import { dealSlipDesk, cutSlipTicket, formatStrip, openRelease, openSlipDesk, parseStrip, verifySlipTicket } from "./slipdesk.mjs";

/** @param {Uint8Array | number[]} bytes */
function b64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function claimant() {
  return b64(hybridKeygen().publicKey);
}

test("stress: strip codec rejects random damage", () => {
  for (let i = 0; i < 40; i += 1) {
    const key = randomBytes(32);
    const text = formatStrip((i % 3) + 1, key);
    const parsed = parseStrip(text);
    assert.equal(parsed.ok, true, text);
    assert.equal(parsed.index, (i % 3) + 1);
    assert.equal(Buffer.compare(parsed.stripKey, key), 0);
    const broken = `${text.slice(0, -1)}${text.endsWith("a") ? "b" : "a"}`;
    assert.equal(parseStrip(broken).ok, false);
  }
  assert.equal(parseStrip("qv1-aaaa").ok, false);
  assert.equal(parseStrip("not-a-strip").ok, false);
});

test("stress: hybrid halves stay independent", () => {
  for (let i = 0; i < 4; i += 1) {
    const hybrid = hybridSelfCheck();
    assert.equal(hybrid.ok, true, JSON.stringify(hybrid));
    assert.equal(hybrid.x25519HalfRejected, true);
    assert.equal(hybrid.kemHalfRejected, true);
  }
});

test("stress: public and sealed batches fail closed", () => {
  const lines = ["alpha-line-one", "beta-line-two", "gamma-line-three"];
  const started = Date.now();
  const pub = sealBatch(lines);
  assert.equal(pub.ok, true, pub.detail);
  assert.ok(Date.now() - started < 8000, "public seal slow");
  assert.equal(verifyLine(pub.pack, lines[0], pub.trust).ok, true);
  assert.equal(verifyLine(pub.pack, "missing-line-xx", pub.trust).ok, false);
  const ticket = cutTicket(pub.pack, lines[1], pub.trust);
  assert.equal(ticket.ok, true);
  assert.equal(verifyTicket(ticket.ticket, lines[1], pub.trust).ok, true);
  assert.equal(verifyTicket(ticket.ticket, lines[0], pub.trust).ok, false);
  assert.equal(JSON.stringify(ticket.ticket).includes(lines[0]), false);
  assert.equal(JSON.stringify(ticket.ticket).includes(lines[2]), false);
  const swapped = structuredClone(pub.pack);
  swapped.leaves[0].proof = swapped.leaves[2].proof;
  assert.equal(verifyLine(swapped, lines[0], pub.trust).ok, false);
  const downgraded = structuredClone(pub.pack);
  downgraded.statement.merkle = "SHA-384-sorted-pair";
  assert.equal(verifyLine(downgraded, lines[0], pub.trust).ok, false);
  assert.equal(sealBatch(["same-line-xx", "same-line-xx"]).ok, false);
  assert.equal(sealBatch(["only-one"]).ok, false);

  const sealedLines = ["sealed-line-aa", "sealed-line-bb", "sealed-line-cc"];
  const sealed = sealDispatch(sealedLines);
  assert.equal(sealed.ok, true, sealed.detail);
  const body = JSON.stringify(sealed.pack);
  for (const line of sealedLines) assert.equal(body.includes(line), false);
  assert.equal(body.includes("secretKey"), false);
  const opened = openSealed(sealed.pack, sealed.recipient.secretKey, 1, sealed.trust);
  assert.equal(opened.ok, true);
  assert.equal(opened.plaintext, sealedLines[1]);
  assert.equal(openWithForeignKey(sealed.pack, sealed.trust).ok, false);
  const flipped = structuredClone(sealed.pack);
  const cipher = flipped.leaves[0].cipher;
  flipped.leaves[0].cipher = `${cipher.slice(0, -1)}${cipher.endsWith("A") ? "B" : "A"}`;
  assert.equal(openSealed(flipped, sealed.recipient.secretKey, 0, sealed.trust).ok, false);
  const brokenKey = structuredClone(sealed.pack);
  brokenKey.recipientPublicKey = "!!!";
  assert.equal(openSealed(brokenKey, sealed.recipient.secretKey, 0, sealed.trust).detail, "recipient key does not match the signature");
  const swappedKey = structuredClone(sealed.pack);
  swappedKey.signatures.mlDsa87.publicKey = swappedKey.signatures.slhDsa.publicKey;
  assert.equal(openSealed(swappedKey, sealed.recipient.secretKey, 0, sealed.trust).ok, false);
});

test("stress: slip desk refuses a swapped strip, one strip, and a second claimant", async () => {
  const alpha = await dealSlipDesk("note-alpha-kappa-1");
  const bravo = await dealSlipDesk("note-bravo-kappa-2");
  assert.equal(alpha.ok, true, alpha.detail);
  assert.equal(bravo.ok, true, bravo.detail);
  assert.ok(alpha.ms < 8000 && bravo.ms < 8000);
  for (const dealt of [alpha, bravo]) {
    const body = JSON.stringify(dealt.pack);
    assert.equal(body.includes("secretKey"), false);
    assert.equal(body.includes(dealt === alpha ? "note-alpha-kappa-1" : "note-bravo-kappa-2"), false);
  }
  const person = hybridKeygen();
  const key = b64(person.publicKey);
  const opened = await openSlipDesk(alpha.pack, {
    strips: [alpha.strips[0].text, alpha.strips[1].text],
    claimantPublicKey: key,
  }, alpha.trust);
  assert.equal(opened.ok, true, opened.detail);
  assert.equal(opened.note, "note-alpha-kappa-1");
  const helpers = await openSlipDesk(bravo.pack, {
    helperSecrets: [
      { index: 2, secretKey: bravo.helpers[1].secretKey },
      { index: 3, secretKey: bravo.helpers[2].secretKey },
    ],
    claimantPublicKey: key,
  }, bravo.trust);
  assert.equal(helpers.ok, true, helpers.detail);
  assert.equal(helpers.note, "note-bravo-kappa-2");
  const one = await openSlipDesk(alpha.pack, { strips: [alpha.strips[0].text], claimantPublicKey: key }, alpha.trust);
  assert.equal(one.ok, false);
  assert.equal(one.detail, "threshold is 2");
  const swapped = await openSlipDesk(alpha.pack, {
    strips: [alpha.strips[0].text, bravo.strips[1].text],
    claimantPublicKey: key,
  }, alpha.trust);
  assert.equal(swapped.ok, false);
  assert.equal(swapped.detail, "wrong key refused");
  const other = claimant();
  const second = await openSlipDesk(alpha.pack, {
    strips: [alpha.strips[0].text, alpha.strips[2].text],
    claimantPublicKey: other,
    prior: opened.release,
  }, alpha.trust);
  assert.equal(second.ok, false);
  assert.equal(second.detail, "a shown release already names another claimant");
  const junk = await openSlipDesk(alpha.pack, {
    strips: [alpha.strips[0].text, alpha.strips[1].text],
    claimantPublicKey: "!!!",
  }, alpha.trust);
  assert.equal(junk.ok, false);
  const ticket = cutSlipTicket(alpha.pack, 3, alpha.trust);
  assert.equal(verifySlipTicket(ticket.ticket, alpha.trust).ok, true, ticket.detail);
  const forged = structuredClone(ticket.ticket);
  forged.leaf = forged.proof[0];
  forged.proof = [ticket.ticket.leaf];
  assert.equal(verifySlipTicket(forged, alpha.trust).ok, false);
  const relabeled = structuredClone(ticket.ticket);
  relabeled.signatures.mlDsa87.publicKey = relabeled.signatures.slhDsa.publicKey;
  assert.equal(verifySlipTicket(relabeled, alpha.trust).ok, false);
  const released = openRelease(opened.release, b64(person.secretKey), alpha.pack, alpha.trust);
  assert.equal(released.note, "note-alpha-kappa-1");
  const enc = hybridEncapsulate(person.publicKey);
  const nonce = randomBytes(12);
  const cipher = gcm(enc.sharedSecret, nonce).encrypt(new TextEncoder().encode("forged-note-kappa"));
  const swappedRelease = openRelease(
    { ...opened.release, kem: b64(enc.cipherText), nonce: b64(nonce), cipher: b64(cipher) },
    b64(person.secretKey),
    alpha.pack,
    alpha.trust,
  );
  assert.equal(swappedRelease.ok, false);
  assert.notEqual(swappedRelease.note, "forged-note-kappa");
  assert.equal(openRelease(opened.release, b64(person.secretKey), undefined, alpha.trust).detail, "release is not bound to the signed pack");
  const renamed = { ...opened.release, claimant: `sha512:${"ab".repeat(64)}` };
  assert.equal(openRelease(renamed, b64(person.secretKey), alpha.pack, alpha.trust).ok, false);
  const torn = structuredClone(alpha.pack);
  torn.leaves[0].publicKey = "!!!";
  const tornOpen = await openSlipDesk(torn, {
    strips: [alpha.strips[0].text, alpha.strips[1].text],
    claimantPublicKey: key,
  }, alpha.trust);
  assert.equal(tornOpen.ok, false);
});

test("stress: random damage fails closed and does not throw", async () => {
  const slip = await dealSlipDesk("damage-note-kappa-8");
  const folio = await dealFolio(
    [{ name: "Ada kappa", handle: "ada-handle-kappa" }, { name: "Bo kappa", handle: "bo-handle-kappa" }],
    { when: "2026-11-20T09:00:00Z", subject: "sealed subject kappa-9" },
    { name: "exhibit-note", body: "file body kappa-3" },
  );
  const batch = sealDispatch(["damage-line-aa", "damage-line-bb", "damage-line-cc"]);
  assert.equal(slip.ok && folio.ok && batch.ok, true, slip.detail || folio.detail || batch.detail);
  const key = claimant();
  const samples = [
    ["slip", slip.pack],
    ["folio", folio.pack],
    ["batch", batch.pack],
  ];
  for (const [kind, pack] of samples) {
    const text = JSON.stringify(pack);
    let exercised = 0;
    for (let i = 0; i < 24; i += 1) {
      const at = 32 + ((i * 97) % Math.max(1, text.length - 64));
      const flipped = `${text.slice(0, at)}${text[at] === "a" ? "b" : "a"}${text.slice(at + 1)}`;
      let parsed;
      try {
        parsed = JSON.parse(flipped);
      } catch {
        continue;
      }
      exercised += 1;
      if (kind === "slip") {
        const opened = await openSlipDesk(parsed, { strips: slip.strips.slice(0, 2).map(/** @param {any} [item] */ (item) => item.text), claimantPublicKey: key }, slip.trust);
        assert.equal(typeof opened.detail, "string");
        if (opened.ok) assert.equal(opened.note, "damage-note-kappa-8");
      } else if (kind === "folio") {
        const verdict = verifyFolio(parsed, folio.trust);
        assert.equal(typeof verdict.detail, "string");
        if (verdict.ok) assert.equal(parsed.statement.root, folio.pack.statement.root);
        const subject = openSubject(parsed, folio.recipientSecret, folio.trust);
        assert.equal(typeof subject.detail, "string");
        if (subject.ok) assert.equal(subject.subject, "sealed subject kappa-9");
      } else {
        const opened = openSealed(parsed, batch.recipient.secretKey, i % 3, batch.trust);
        assert.equal(typeof opened.detail, "string");
        if (opened.ok) assert.ok(["damage-line-aa", "damage-line-bb", "damage-line-cc"].includes(opened.plaintext));
      }
    }
    assert.ok(exercised > 0, kind);
  }
});

test("stress: service desk hold, reshare, frame, alias length, and agent", async () => {
  const note = "service-note-kappa-7";
  const first = await dealSlipDesk(note);
  assert.equal(first.ok, true);
  const challenge = "ab".repeat(16);
  const hold = answerHold(first.pack, 1, first.helpers[0].secretKey, challenge, first.trust);
  assert.equal(hold.ok, true, hold.detail);
  assert.equal(checkHold(first.strips[0].text, challenge, hold.answer).ok, true);
  assert.equal(checkHold(first.strips[1].text, challenge, hold.answer).ok, false);
  assert.equal(checkHold(first.strips[0].text, "cd".repeat(16), hold.answer).ok, false);
  assert.equal(answerHold(first.pack, 1, first.helpers[1].secretKey, challenge, first.trust).ok, false);
  const unsigned = structuredClone(first.pack);
  unsigned.signatures.mlDsa87.value = "AAAA";
  assert.equal(answerHold(unsigned, 1, first.helpers[0].secretKey, challenge, first.trust).ok, false);
  const second = await dealSlipDesk(note);
  const stale = await openSlipDesk(second.pack, {
    strips: [first.strips[0].text, first.strips[1].text],
    claimantPublicKey: claimant(),
  }, second.trust);
  assert.equal(stale.ok, false);
  const frame = oneFrame(first.pack, first.strips[0].text);
  assert.equal(frame.ok, true, frame.detail);
  assert.ok(frame.frame.length <= 120, frame.frame.length);
  assert.equal(readFrame(frame.frame, first.pack).ok, true);
  const cut = frame.frame[10] === "0" ? "1" : "0";
  assert.equal(readFrame(`${frame.frame.slice(0, 10)}${cut}${frame.frame.slice(11)}`, first.pack).ok, false);
  const alias = mintAlias();
  const short = sealAlias(alias, "m");
  const long = sealAlias(alias, "x".repeat(200));
  assert.equal(short.ok, true, short.detail);
  assert.equal(long.ok, true, long.detail);
  assert.equal(short.drop.cipher.length, long.drop.cipher.length);
  assert.equal(openAlias(short.drop, alias.secretKey).message, "m");
  assert.equal(openAlias(long.drop, alias.secretKey).message, "x".repeat(200));
  assert.equal(JSON.stringify(short.drop).includes("secretKey"), false);
  const dead = retireAlias(alias);
  assert.equal(sealAlias(dead, "m").detail, "alias retired");
  assert.equal(sealAlias(alias, "😀".repeat(80)).detail, "message length");
  const agent = agentPermit(first.pack, hybridKeygen().publicKey);
  assert.equal(agent.ok, true);
  assert.equal(openAsAgent(agent.permit).detail, "agent cannot open");
});

test("stress: folio hides fields and refuses a dead window", async () => {
  const contacts = [
    { name: "Ada kappa", handle: "ada-handle-kappa" },
    { name: "Bo kappa", handle: "bo-handle-kappa" },
  ];
  const subject = "sealed subject kappa-9";
  const body = "file body kappa-3";
  const dealt = await dealFolio(contacts, { when: "2026-11-20T09:00:00Z", subject }, { name: "exhibit-note", body });
  assert.equal(dealt.ok, true, dealt.detail);
  assert.ok(dealt.ms < 8000);
  const pack = dealt.pack;
  const text = JSON.stringify(pack);
  assert.equal(text.includes(contacts[0].name), false);
  assert.equal(text.includes(subject), false);
  assert.equal(text.includes(body), false);
  assert.equal(text.includes("secretKey"), false);
  assert.equal(revealField(pack, 0, "name", contacts[0].name, dealt.trust).ok, true);
  assert.equal(revealField(pack, 0, "handle", contacts[0].name, dealt.trust).ok, false);
  assert.equal(elidedCard(pack, 1, dealt.trust).ok, true);
  const opened = openSubject(pack, dealt.recipientSecret, dealt.trust);
  assert.equal(opened.subject, subject);
  assert.equal(openSubject(pack, b64(hybridKeygen().secretKey), dealt.trust).detail, "wrong key refused");
  const challenge = "0123456789abcdef0123456789abcdef";
  const fresh = freshAnswer(pack.statement.root, challenge, 5_000, 1_000);
  assert.equal(checkFresh(pack.statement.root, challenge, 5_400, 1_000, fresh).ok, true);
  assert.equal(checkFresh(pack.statement.root, challenge, 6_100, 1_000, fresh).detail, "stale window refused");
  assert.equal(checkFresh(pack.statement.root, challenge, 5_000, 0, fresh).detail, "stale window refused");
  assert.equal(checkFresh(pack.statement.root, challenge, -1, 1_000, fresh).detail, "stale window refused");
  assert.equal(freshAnswer(pack.statement.root, "short", 5_000, 1_000).id, -1);
  const tampered = structuredClone(pack);
  tampered.statement.maySpend = true;
  assert.equal(verifyFolio(tampered, dealt.trust).detail, "spend flag is refused");
  const hash = structuredClone(pack);
  hash.statement.merkle = "SHA-384-sorted-pair";
  assert.equal(verifyFolio(hash, dealt.trust).detail, "hash was downgraded");
  const moved = structuredClone(pack);
  moved.archive[0].leaf = moved.contacts[0].leaf;
  moved.archive[0].proof = moved.contacts[0].proof;
  assert.equal(verifyFolio(moved, dealt.trust).ok, false);
  const junkPack = structuredClone(pack);
  junkPack.recipientPublicKey = "!!!";
  assert.equal(verifyFolio(junkPack, dealt.trust).ok, false);
  const wide = await dealFolio(contacts, { when: "2026-11-20T09:00:00Z", subject: "😀".repeat(40) }, { name: "exhibit-note", body });
  assert.equal(wide.ok, false);
  assert.equal(wide.detail, "subject does not fit");
});
