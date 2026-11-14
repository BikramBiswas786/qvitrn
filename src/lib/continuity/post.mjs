/**
 * qv-post@1
 * Local send, receive, alias, and calendar sync.
 * A letter is sealed to the alias key, the inbox file, and a device key.
 * The device key stays in this process. It is not in either file.
 * Those two files do not open the letter. A memory image of this process still can.
 * The letter opens once (the device key is wiped). To read it again, keep it in a sealed letter store: a file
 * encrypted under a passphrase (scrypt, AES-256-GCM). The store holds no plaintext and no key from either file.
 * Local files and localhost listeners only: no public mail server, no public name server, no public calendar host. Separate from vault@2.
 */
import { gcm } from "@noble/ciphers/aes.js";
import { scrypt } from "@noble/hashes/scrypt.js";
import { sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { canonical } from "./envelope.mjs";
import { hybridDecapsulate, hybridEncapsulate, hybridKeygen } from "./hybrid3.mjs";
import { createMailHost, deliverSmtp, signDirectory, verifyDeliveryReceipt } from "./smtp.mjs";
import { foreignTrust } from "../trust/trust.mjs";
import { aliasIdOf, signCard, verifyCard, verifyLetter } from "./aliascard.mjs";

const BUCKET = 512;
const te = new TextEncoder();
const td = new TextDecoder();
const devices = new Map();

export function parkDevices() {
  const saved = new Map(devices);
  devices.clear();
  return () => {
    for (const [key, value] of saved) if (!devices.has(key)) devices.set(key, value);
    saved.clear();
  };
}

/**
 * A refusal. Typed loosely so callers can read fields of the success shape after checking ok.
 * @param {string} detail
 * @returns {any}
 */
function fail(detail) {
  return { ok: false, detail };
}

/** @param {Uint8Array | number[]} bytes */
function b64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

/** @param {string} text */
function unb64(text) {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** @param {any} [publicKey] */
function fingerprint(publicKey) {
  return `sha512:${bytesToHex(sha512(publicKey))}`;
}

/** @param {any} [text] */
function pad(text) {
  const encoded = te.encode(text);
  if (encoded.length < 1 || encoded.length > BUCKET - 2) return null;
  const out = new Uint8Array(BUCKET);
  out.set(encoded);
  if (encoded.length < BUCKET - 2) out.set(randomBytes(BUCKET - 2 - encoded.length), encoded.length);
  out[BUCKET - 2] = encoded.length >> 8;
  out[BUCKET - 1] = encoded.length & 255;
  return out;
}

/** @param {any} [bytes] */
function unpad(bytes) {
  if (bytes.length !== BUCKET) return null;
  const length = (bytes[BUCKET - 2] << 8) | bytes[BUCKET - 1];
  if (length < 1 || length > BUCKET - 2) return null;
  return td.decode(bytes.subarray(0, length));
}

/** @param {any} [label] */
export function createAlias(label) {
  if (typeof label !== "string" || label.length < 2 || label.length > 32) return fail("alias refused");
  const box = hybridKeygen();
  const inbox = hybridKeygen();
  const device = hybridKeygen();
  const sign = ml_dsa87.keygen();
  const publicKeys = { boxPk: b64(box.publicKey), inboxPk: b64(inbox.publicKey), devicePk: b64(device.publicKey), signPk: b64(sign.publicKey) };
  const alias = {
    type: "qv-alias@1",
    label,
    id: aliasIdOf(publicKeys),
    boxPk: b64(box.publicKey),
    boxSk: b64(box.secretKey),
    inboxPk: b64(inbox.publicKey),
    devicePk: b64(device.publicKey),
    signPk: b64(sign.publicKey),
    signSk: b64(sign.secretKey),
    state: "active",
  };
  devices.set(alias.id, device.secretKey);
  const inboxFile = {
    type: "qv-inbox@1",
    id: alias.id,
    inboxSk: b64(inbox.secretKey),
    note: "Not on the alias card. Not the device key.",
  };
  return { ok: true, alias, inbox: inboxFile, detail: "Alias created. The device key stays in this process." };
}

/** @param {any} [alias] */
export function publishAlias(alias) {
  if (alias?.type !== "qv-alias@1" || typeof alias.id !== "string" || typeof alias.boxPk !== "string") return fail("alias refused");
  if (alias.state !== "active" || !alias.signSk) return fail("alias retired");
  const card = signCard(alias, "active");
  const text = JSON.stringify(card);
  if (!alias.inboxPk || text.includes("boxSk") || text.includes("inboxSk") || (alias.boxSk && text.includes(alias.boxSk))) return fail("card leaked");
  if (!verifyCard(card).ok) return fail("alias refused");
  return { ok: true, card, detail: "Signed public card. The id is a hash of its keys. No registrar needed." };
}

/** @param {any} [left] @param {any} [right] */
export function mergeAliasCards(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right)) return fail("alias refused");
  const byId = new Map();
  for (const card of [...left, ...right]) {
    const checked = verifyCard(card);
    if (!checked.ok) return fail(checked.detail ?? "alias refused");
    const prior = byId.get(card.id);
    if (!prior) byId.set(card.id, card);
    else if (card.state === "retired") byId.set(card.id, card);
    else if (prior.boxPk !== card.boxPk) return fail("alias conflict");
  }
  return { ok: true, cards: [...byId.values()], detail: "Alias book merged. A retired card wins." };
}

/** @param {any} [alias] */
export function retireAlias(alias) {
  if (alias?.type !== "qv-alias@1" || alias.state !== "active" || !alias.signSk) return fail("alias refused");
  const card = signCard(alias, "retired");
  devices.delete(alias.id);
  return {
    ok: true,
    card,
    alias: { ...alias, state: "retired", boxSk: "", signSk: "" },
    detail: "Alias retired in this object. The device key is dropped in this process.",
  };
}

function mixSecrets(/** @type {any[]} */ ...parts) {
  if (parts.length < 2) return null;
  const width = parts[0]?.length;
  if (!Number.isInteger(width) || width < 16) return null;
  const out = new Uint8Array(width);
  for (const part of parts) {
    if (!(part instanceof Uint8Array) || part.length !== width) return null;
    for (let i = 0; i < width; i += 1) out[i] ^= part[i];
  }
  return out;
}

/** @param {any} [cards] */
export function hostDirectory(cards, signer = createMailHost()) {
  if (!Array.isArray(cards) || cards.length < 1) return fail("alias refused");
  for (const card of cards) {
    if (card?.type !== "qv-alias-card@1" || typeof card.id !== "string") return fail("alias refused");
  }
  const signed = signDirectory(cards, signer);
  return { ok: true, directory: signed.directory, trust: signed.trust, host: signer, detail: "Signed alias directory file. You decide who is listed. The same local host signs delivery receipts." };
}

/**
 * @param {any} [fromAlias] @param {any} [toCard] @param {any} [subject] @param {any} [body]
 * @param {{ id?: string }} [options]
 */
export function sendMail(fromAlias, toCard, subject, body, options = {}) {
  if (fromAlias?.type !== "qv-alias@1" || fromAlias.state !== "active" || !fromAlias.signSk || !fromAlias.boxSk) return fail("alias retired");
  if (!verifyCard(toCard).ok) return fail("alias refused");
  if (toCard?.type !== "qv-alias-card@1" || toCard.state === "retired" || typeof toCard.boxPk !== "string" || typeof toCard.inboxPk !== "string" || typeof toCard.devicePk !== "string") return fail("alias refused");
  if (typeof subject !== "string" || subject.length < 1 || subject.length > 80) return fail("letter refused");
  if (typeof body !== "string" || body.length < 1 || body.length > 400) return fail("letter refused");
  const packed = JSON.stringify({ subject, body });
  const padded = pad(packed);
  if (!padded) return fail("letter refused");
  const id = typeof options.id === "string" && /^[0-9a-f]{32}$/.test(options.id) ? options.id : bytesToHex(randomBytes(16));
  const subjectHash = bytesToHex(sha512(te.encode(subject)));
  const boxEnc = hybridEncapsulate(unb64(toCard.boxPk));
  const inboxEnc = hybridEncapsulate(unb64(toCard.inboxPk));
  const deviceEnc = hybridEncapsulate(unb64(toCard.devicePk));
  const shared = mixSecrets(boxEnc.sharedSecret, inboxEnc.sharedSecret, deviceEnc.sharedSecret);
  if (!shared) return fail("letter refused");
  const nonce = randomBytes(12);
  const aad = te.encode(`qv-post@1|${id}|${fromAlias.id}|${toCard.id}|${subjectHash}`);
  const letterBody = {
    type: "qv-letter@2",
    id,
    from: fromAlias.id,
    to: toCard.id,
    subjectHash,
    kem: b64(boxEnc.cipherText),
    inboxKem: b64(inboxEnc.cipherText),
    deviceKem: b64(deviceEnc.cipherText),
    nonce: b64(nonce),
    cipher: b64(gcm(shared, nonce, aad).encrypt(padded)),
    signPk: fromAlias.signPk,
  };
  const letter = { ...letterBody, sig: b64(ml_dsa87.sign(te.encode(canonical(letterBody)), unb64(fromAlias.signSk))) };
  if (JSON.stringify(letter).includes(subject) || JSON.stringify(letter).includes(body)) return fail("letter leaked");
  return { ok: true, letter, detail: "Letter sealed to that alias. It is a file you hand over." };
}

/**
 * Open a letter once. It needs the sender card and a delivery receipt from a mail host pinned in `trust`;
 * a letter handed over outside the mail handshake does not open.
 * @param {any} [alias]
 * @param {any} [letter]
 * @param {any} [senderCard]
 * @param {any} [inbox]
 * @param {any} [receipt]
 * @param {any} [trust]
 * @param {{ store?: any, passphrase?: string }} [keep] when given, the opened letter is also sealed into this letter store
 */
export function receiveMail(alias, letter, senderCard, inbox, receipt, trust, keep) {
  if (alias?.type !== "qv-alias@1") return fail("alias refused");
  if (alias.state !== "active" || !alias.boxSk) return fail("alias retired");
  if (inbox?.type !== "qv-inbox@1" || inbox.id !== alias.id || typeof inbox.inboxSk !== "string") return fail("inbox file missing");
  const verdict = verifyLetter(letter, senderCard);
  if (!verdict.ok) return verdict;
  const delivered = verifyDeliveryReceipt(receipt, letter, trust);
  if (!delivered.ok) return delivered;
  const deviceSk = devices.get(alias.id);
  if (!deviceSk) return fail("device key is not in this process");
  if (letter.to !== alias.id) return fail("letter refused");
  try {
    const aad = te.encode(`qv-post@1|${letter.id}|${letter.from}|${letter.to}|${letter.subjectHash}`);
    const shared = mixSecrets(hybridDecapsulate(unb64(letter.kem), unb64(alias.boxSk)), hybridDecapsulate(unb64(letter.inboxKem), unb64(inbox.inboxSk)), hybridDecapsulate(unb64(letter.deviceKem), deviceSk));
    if (!shared) return fail("letter refused");
    const opened = unpad(gcm(shared, unb64(letter.nonce), aad).decrypt(unb64(letter.cipher)));
    if (!opened) return fail("letter refused");
    const parsed = JSON.parse(opened);
    if (typeof parsed.subject !== "string" || typeof parsed.body !== "string") return fail("letter refused");
    if (bytesToHex(sha512(te.encode(parsed.subject))) !== letter.subjectHash) return fail("letter refused");
    /** @type {any} */
    let kept = null;
    if (keep) {
      kept = keepLetter(keep.store, keep.passphrase, letter, parsed.subject, parsed.body);
      if (!kept.ok) return kept;
    }
    deviceSk.fill(0);
    devices.delete(alias.id);
    if (kept) return { ok: true, subject: parsed.subject, body: parsed.body, store: kept.store, detail: "Letter opened and kept in your sealed letter store. The device key in this process was wiped." };
    return { ok: true, subject: parsed.subject, body: parsed.body, detail: "Letter opened. The device key in this process was wiped." };
  } catch {
    return fail("letter refused");
  }
}

export const LETTER_STORE_TYPE = "qv-letter-store@1";
const STORE_CHECK = "qv-letter-store@1|check";
const STORE_N = 2 ** 15;

/** @param {any} [passphrase] @param {any} [kdf] */
function storeKey(passphrase, kdf) {
  if (typeof passphrase !== "string" || passphrase.length < 10 || passphrase.length > 200) return null;
  if (kdf?.name !== "scrypt" || kdf.N !== STORE_N || kdf.r !== 8 || kdf.p !== 1 || typeof kdf.salt !== "string") return null;
  return scrypt(te.encode(passphrase), unb64(kdf.salt), { N: kdf.N, r: kdf.r, p: kdf.p, dkLen: 32 });
}

/** @param {any} [store] @param {any} [passphrase] */
function unlockStore(store, passphrase) {
  if (store?.type !== LETTER_STORE_TYPE || !Array.isArray(store.entries) || !store.check) return fail("letter store refused");
  const key = storeKey(passphrase, store.kdf);
  if (!key) return fail("passphrase refused");
  try {
    const check = td.decode(gcm(key, unb64(store.check.nonce), te.encode(LETTER_STORE_TYPE)).decrypt(unb64(store.check.cipher)));
    if (check !== STORE_CHECK) return fail("passphrase refused");
  } catch {
    key.fill(0);
    return fail("passphrase refused");
  }
  return { ok: true, key };
}

/** A new, empty sealed letter store. The passphrase is not stored. @param {any} [passphrase] */
export function createLetterStore(passphrase) {
  const kdf = { name: "scrypt", N: STORE_N, r: 8, p: 1, salt: b64(randomBytes(16)) };
  const key = storeKey(passphrase, kdf);
  if (!key) return fail("passphrase refused");
  const nonce = randomBytes(12);
  const check = { nonce: b64(nonce), cipher: b64(gcm(key, nonce, te.encode(LETTER_STORE_TYPE)).encrypt(te.encode(STORE_CHECK))) };
  key.fill(0);
  return { ok: true, store: { type: LETTER_STORE_TYPE, kdf, check, entries: [] }, detail: "Sealed letter store created. It is a file; the passphrase is not in it." };
}

/** @param {any} [entry] */
function entryAad(entry) {
  return te.encode(`${LETTER_STORE_TYPE}|${entry.id}|${entry.from}|${entry.to}|${entry.subjectHash}|${entry.letterDigest}`);
}

/** @param {any} [store] @param {any} [passphrase] @param {any} [letter] @param {any} [subject] @param {any} [body] */
function keepLetter(store, passphrase, letter, subject, body) {
  const unlocked = unlockStore(store, passphrase);
  if (!unlocked.ok) return unlocked;
  if (store.entries.some(/** @param {any} [item] */ (item) => item.id === letter.id)) {
    unlocked.key.fill(0);
    return fail("letter already kept");
  }
  const padded = pad(JSON.stringify({ subject, body }));
  if (!padded) return fail("letter refused");
  const nonce = randomBytes(12);
  const entry = { id: letter.id, from: letter.from, to: letter.to, subjectHash: letter.subjectHash, letterDigest: bytesToHex(sha512(te.encode(canonical(letter)))), nonce: b64(nonce), cipher: "" };
  entry.cipher = b64(gcm(unlocked.key, nonce, entryAad(entry)).encrypt(padded));
  unlocked.key.fill(0);
  return { ok: true, store: { ...store, entries: [...store.entries, entry] } };
}

/**
 * Read a kept letter again. Needs the store file and its passphrase; any edit to an entry is refused.
 * @param {any} [store] @param {any} [passphrase] @param {any} [id]
 */
export function readKeptLetter(store, passphrase, id) {
  const unlocked = unlockStore(store, passphrase);
  if (!unlocked.ok) return unlocked;
  const entry = store.entries.find(/** @param {any} [item] */ (item) => item.id === id);
  if (!entry) {
    unlocked.key.fill(0);
    return fail("letter not in store");
  }
  try {
    const opened = unpad(gcm(unlocked.key, unb64(entry.nonce), entryAad(entry)).decrypt(unb64(entry.cipher)));
    if (!opened) return fail("kept letter refused");
    const parsed = JSON.parse(opened);
    if (bytesToHex(sha512(te.encode(parsed.subject))) !== entry.subjectHash) return fail("kept letter refused");
    return { ok: true, subject: parsed.subject, body: parsed.body, from: entry.from, detail: "Read again from your sealed letter store." };
  } catch {
    return fail("kept letter refused");
  } finally {
    unlocked.key.fill(0);
  }
}

/** @param {any} [local] @param {any} [remote] @param {any} [cards] */
export function syncMailbox(local, remote, cards) {
  if (!Array.isArray(local) || !Array.isArray(remote)) return fail("mailbox refused");
  const byId = new Map();
  for (const letter of [...local, ...remote]) {
    const card = Array.isArray(cards) ? cards.find((item) => item?.id === letter?.from) : null;
    const verdict = verifyLetter(letter, card);
    if (!verdict.ok) return verdict;
    const prior = byId.get(letter.id);
    if (prior && prior.cipher !== letter.cipher) return fail("mailbox conflict");
    byId.set(letter.id, letter);
  }
  return { ok: true, letters: [...byId.values()], detail: "Mailbox synced. No server." };
}

/**
 * @param {any} [alias] @param {any} [when] @param {any} [minutes]
 * @param {{ id?: string }} [options]
 */
export function signEvent(alias, when, minutes, options = {}) {
  if (alias?.type !== "qv-alias@1" || alias.state !== "active" || !alias.signSk) return fail("alias retired");
  if (typeof when !== "string" || !when.endsWith("Z") || !Number.isInteger(minutes) || minutes < 1 || minutes > 24 * 60) return fail("calendar refused");
  const id = typeof options.id === "string" && /^[0-9a-f]{16}$/.test(options.id) ? options.id : bytesToHex(randomBytes(8));
  const body = { type: "qv-cal-event@1", id, when, minutes, organizer: alias.id, signPk: alias.signPk };
  try {
    return { ok: true, event: { ...body, sig: b64(ml_dsa87.sign(te.encode(canonical(body)), unb64(alias.signSk))) }, detail: "Event signed. The subject is not in it." };
  } catch {
    return fail("calendar refused");
  }
}

/** @param {any} [event] @param {any} [cards] */
function verifyEvent(event, cards) {
  if (event?.type !== "qv-cal-event@1" || typeof event.sig !== "string") return fail("calendar refused");
  // The organizer must be a signed alias card whose signing key made this event.
  const card = Array.isArray(cards) ? cards.find((item) => item?.id === event.organizer) : null;
  if (!card || !verifyCard(card).ok || card.signPk !== event.signPk) return fail("organizer card refused");
  const body = { type: event.type, id: event.id, when: event.when, minutes: event.minutes, organizer: event.organizer, signPk: event.signPk };
  let signed = false;
  try {
    signed = ml_dsa87.verify(unb64(event.sig), te.encode(canonical(body)), unb64(event.signPk));
  } catch {
    signed = false;
  }
  if (!signed) return fail("calendar refused");
  return { ok: true };
}

/** @param {any} [left] @param {any} [right] @param {any} [cards] */
export function mergeCalendars(left, right, cards) {
  if (!Array.isArray(left) || !Array.isArray(right)) return fail("calendar refused");
  const byId = new Map();
  for (const event of [...left, ...right]) {
    const verdict = verifyEvent(event, cards);
    if (!verdict.ok) return verdict;
    const prior = byId.get(event.id);
    if (prior && (prior.when !== event.when || prior.minutes !== event.minutes)) return fail("calendar conflict");
    byId.set(event.id, event);
  }
  return { ok: true, events: [...byId.values()], detail: "Calendar merged. No server." };
}

/** @param {any} [events] @param {any} [cards] */
export function eventsToIcs(events, cards) {
  if (!Array.isArray(events) || events.length < 1) return fail("calendar refused");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Q-VITRN//post//EN"];
  for (const event of events) {
    if (!verifyEvent(event, cards).ok) return fail("calendar refused");
    const stamp = event.when.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    lines.push("BEGIN:VEVENT", `UID:${event.id}`, `DTSTART:${stamp}`, `DURATION:PT${event.minutes}M`, "SUMMARY:sealed", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  const ics = lines.join("\r\n");
  return { ok: true, ics, detail: "Calendar exported. The subject is not in the file." };
}

export async function rehearsePost() {
  const started = Date.now();
  const ada = createAlias("ada-desk");
  const bo = createAlias("bo-desk");
  if (!ada.ok || !bo.ok) return { ok: false, steps: [{ id: "alias", ok: false, detail: "alias refused" }], ms: 0, status: "Post failed." };
  const saved = JSON.parse(JSON.stringify(bo.alias));
  const card = publishAlias(bo.alias);
  const sender = publishAlias(ada.alias);
  const sent = card.ok ? sendMail(ada.alias, card.card, "quantum-note", "pad-body-qv") : fail("letter refused");
  const hosted = card.ok && sender.ok ? hostDirectory([card.card, sender.card]) : fail("alias refused");
  const directory = hosted.ok ? JSON.parse(JSON.stringify(hosted.directory)) : null;
  const skipped = directory ? deliverSmtp(["DATA", "."], directory, hosted.trust) : fail("smtp refused");
  const loose = sent.ok && card.ok
    ? deliverSmtp(
        ["EHLO qvitrn.local", `MAIL FROM:<${ada.alias.id}@qvitrn.local>`, `RCPT TO:<${bo.alias.id}@qvitrn.local>`, "DATA", JSON.stringify(sent.letter), ".", "QUIT"],
        [card.card],
        hosted.trust,
      )
    : fail("directory file required");
  const dialogue = sent.ok && directory
    ? deliverSmtp(
        ["EHLO qvitrn.local", `MAIL FROM:<${ada.alias.id}@qvitrn.local>`, `RCPT TO:<${bo.alias.id}@qvitrn.local>`, "DATA", JSON.stringify(sent.letter), ".", "QUIT"],
        directory,
        hosted.trust,
        hosted.host,
      )
    : fail("smtp refused");
  const handed = dialogue.ok ? receiveMail(bo.alias, dialogue.letter, sender.card, bo.inbox) : fail("delivery receipt required");
  const otherHost = hostDirectory([card.card, sender.card]);
  const foreignReceipt = sent.ok && directory ? deliverSmtp(
    ["EHLO qvitrn.local", `MAIL FROM:<${ada.alias.id}@qvitrn.local>`, `RCPT TO:<${bo.alias.id}@qvitrn.local>`, "DATA", JSON.stringify(sent.letter), ".", "QUIT"],
    otherHost.directory,
    otherHost.trust,
    otherHost.host,
  ) : fail("smtp refused");
  const foreignOpen = foreignReceipt.ok ? receiveMail(bo.alias, dialogue.letter, sender.card, bo.inbox, foreignReceipt.receipt, hosted.trust) : fail("delivery keys are not pinned in your trust root");
  const after550 = directory ? deliverSmtp(["EHLO qvitrn.local", `MAIL FROM:<${ada.alias.id}@qvitrn.local>`, "RCPT TO:<nobody@qvitrn.local>", "DATA", JSON.stringify(sent.letter), ".", "QUIT"], directory, hosted.trust, hosted.host) : fail("alias refused");
  const strangerFrom = directory ? deliverSmtp(["EHLO qvitrn.local", "MAIL FROM:<ceo@bank.example>", `RCPT TO:<${bo.alias.id}@qvitrn.local>`, "DATA", JSON.stringify(sent.letter), ".", "QUIT"], directory, hosted.trust, hosted.host) : fail("sender is not a listed alias card");
  const wrongFrom = directory ? deliverSmtp(["EHLO qvitrn.local", `MAIL FROM:<${bo.alias.id}@qvitrn.local>`, `RCPT TO:<${bo.alias.id}@qvitrn.local>`, "DATA", JSON.stringify(sent.letter), ".", "QUIT"], directory, hosted.trust, hosted.host) : fail("MAIL FROM does not match the letter sender");
  const pass = `store-${bytesToHex(randomBytes(8))}`;
  const made = createLetterStore(pass);
  const opened = dialogue.ok && made.ok ? receiveMail(bo.alias, dialogue.letter, sender.card, bo.inbox, dialogue.receipt, hosted.trust, { store: made.store, passphrase: pass }) : fail("letter refused");
  const storeText = opened.store ? JSON.stringify(opened.store) : "";
  const reread = opened.store ? readKeptLetter(JSON.parse(storeText), pass, dialogue.letter.id) : fail("letter store refused");
  const badPass = opened.store ? readKeptLetter(opened.store, "not-the-passphrase", dialogue.letter.id) : fail("letter store refused");
  const editedStore = opened.store ? { ...opened.store, entries: opened.store.entries.map(/** @param {any} [entry] */ (entry) => ({ ...entry, from: card.card.id })) } : null;
  const edited = editedStore ? readKeptLetter(editedStore, pass, dialogue.letter.id) : fail("letter store refused");
  const wiped = dialogue.ok ? receiveMail(bo.alias, dialogue.letter, sender.card, bo.inbox, dialogue.receipt, hosted.trust) : fail("device key is not in this process");
  const wrong = sent.ok ? receiveMail(ada.alias, sent.letter, sender.card, ada.inbox) : fail("letter refused");
  const away = sent.ok ? parkDevices() : () => {};
  const savedOpen = sent.ok ? receiveMail(saved, sent.letter, sender.card) : fail("letter refused");
  const withInbox = sent.ok ? receiveMail(saved, sent.letter, sender.card, bo.inbox, dialogue.receipt, hosted.trust) : fail("letter refused");
  away();
  const retired = retireAlias(bo.alias);
  const retiredCard = retired.ok ? { ok: true, card: retired.card } : fail("alias refused");
  const book = card.ok && retiredCard.ok ? mergeAliasCards([card.card], [retiredCard.card]) : fail("alias refused");
  const nextSend = book.ok ? sendMail(ada.alias, book.cards.find(/** @param {any} [item] */ (item) => item.id === bo.alias.id), "after-retire", "should-fail") : fail("alias refused");
  const after = sent.ok && retired.ok ? receiveMail(retired.alias, sent.letter, sender.card) : fail("alias retired");
  const second = card.ok ? sendMail(ada.alias, card.card, "second-note", "sync-body-qv") : fail("letter refused");
  const synced = sent.ok && second.ok ? syncMailbox([sent.letter], [second.letter], [sender.card]) : fail("mailbox refused");
  const again = synced.ok ? syncMailbox(synced.letters, [sent.letter], [sender.card]) : fail("mailbox refused");
  const letterId = "cd".repeat(16);
  const clashA = card.ok ? sendMail(ada.alias, card.card, "clash-one", "clash-body-a", { id: letterId }) : fail("letter refused");
  const clashB = card.ok ? sendMail(ada.alias, card.card, "clash-two", "clash-body-b", { id: letterId }) : fail("letter refused");
  const clash = clashA.ok && clashB.ok ? syncMailbox([clashA.letter], [clashB.letter], [sender.card]) : fail("mailbox refused");
  const eventA = signEvent(ada.alias, "2026-11-16T09:00:00.000Z", 30);
  const eventB = signEvent(ada.alias, "2026-11-16T11:00:00.000Z", 45);
  const sameId = "ab".repeat(8);
  const eventC = signEvent(ada.alias, "2026-11-16T09:00:00.000Z", 90, { id: sameId });
  const eventD = signEvent(ada.alias, "2026-11-16T09:00:00.000Z", 15, { id: sameId });
  const merged = eventA.ok && eventB.ok ? mergeCalendars([eventA.event], [eventB.event], [sender.card]) : fail("calendar refused");
  const conflict = eventC.ok && eventD.ok ? mergeCalendars([eventC.event], [eventD.event], [sender.card]) : fail("calendar refused");
  const ics = merged.ok ? eventsToIcs(merged.events, [sender.card]) : fail("calendar refused");
  const eve = createAlias("eve-desk");
  const eveCard = eve.ok ? publishAlias(eve.alias) : fail("alias refused");
  const fakeRetire = card.ok ? { ...card.card, state: "retired" } : null;
  const forgedRetire = fakeRetire ? mergeAliasCards([card.card], [fakeRetire]) : fail("alias refused");
  const mitmCard = eveCard.ok && card.ok ? { ...eveCard.card, id: card.card.id, label: card.card.label } : null;
  const mitmSend = mitmCard ? sendMail(ada.alias, mitmCard, "for-bo-only", "mitm-body-qv") : fail("alias refused");
  const spoof = eve.ok && sender.ok ? sendMail({ ...eve.alias, id: sender.card.id }, card.card, "from-ada-really", "spoof-body-qv") : fail("letter refused");
  const spoofOpen = spoof.ok ? receiveMail(bo.alias, spoof.letter, sender.card, bo.inbox) : fail("sender card refused");
  const noCard = spoof.ok ? receiveMail(bo.alias, spoof.letter, undefined, bo.inbox) : fail("sender card required");
  const fakeEvent = eve.ok && sender.ok ? signEvent({ ...eve.alias, id: sender.card.id }, "2026-11-20T09:00:00.000Z", 30) : fail("calendar refused");
  const organizerSpoof = fakeEvent.ok ? mergeCalendars([fakeEvent.event], [], [sender.card, eveCard.card]) : fail("organizer card refused");
  const foreignDirectory = directory ? deliverSmtp(["EHLO qvitrn.local"], directory, foreignTrust()) : fail("smtp refused");
  const steps = [
    { id: "directory-pinned", ok: foreignDirectory.detail === "directory keys are not pinned in your trust root", detail: "A directory signed by keys not pinned in your trust root was refused." },
    { id: "signed-cards", ok: forgedRetire.ok === false && mitmSend.ok === false, detail: "An unsigned retire card and a card whose id doesn't match its keys were refused." },
    { id: "sender-card-required", ok: spoofOpen.ok === false && noCard.detail === "sender card required", detail: "A letter that claims another sender, or comes without a sender card, was refused." },
    { id: "organizer-bound", ok: organizerSpoof.detail === "organizer card refused", detail: "An event signed by a key that isn't the organizer's card was refused." },
    { id: "card-public", ok: card.ok === true && !JSON.stringify(card.card).includes(bo.alias.boxSk), detail: "Public card only." },
    { id: "smtp-550-ends-session", ok: after550.ok === false && after550.ended === true && after550.replies.at(-2) === "550 alias refused" && !after550.replies.includes("354 end with .") && !after550.replies.includes("250 queued"), detail: "After a 550 the session ends. DATA is never read and nothing is queued." },
    { id: "mail-from-bound", ok: strangerFrom.detail === "sender is not a listed alias card" && wrongFrom.detail === "MAIL FROM does not match the letter sender", detail: "MAIL FROM must name a listed, signed sender card, and that card must have signed the letter." },
    { id: "delivery-receipt-required", ok: handed.detail === "delivery receipt required" && foreignOpen.detail === "delivery keys are not pinned in your trust root", detail: "A letter handed over outside the mail handshake, or with a receipt from a host your trust root doesn't pin, does not open." },
    { id: "smtp-dialogue", ok: skipped.detail === "smtp refused" && loose.detail === "directory file required" && dialogue.ok === true && opened.ok === true && wiped.detail === "device key is not in this process", detail: "Directory file required. Mail handshake delivered with a signed receipt. The letter itself opens once: the device key was wiped." },
    {
      id: "sealed-letter-store",
      ok: reread.ok === true && opened.ok === true && reread.subject === opened.subject && reread.body === opened.body && badPass.detail === "passphrase refused" && edited.detail === "kept letter refused" && !storeText.includes(opened.subject ?? "\u0000") && !storeText.includes(bo.inbox.inboxSk) && !storeText.includes(pass),
      detail: "The opened letter was kept in a sealed store file and read again with its passphrase. A wrong passphrase and an edited entry were refused. The store holds no plaintext, no inbox key, and no passphrase.",
    },
    { id: "letter-private", ok: sent.ok === true && !JSON.stringify(sent.letter).includes("quantum-note") && !JSON.stringify(sent.letter).includes("pad-body-qv"), detail: "Subject absent from the file." },
    { id: "wrong-alias", ok: wrong.ok === false, detail: "Wrong alias refused." },
    { id: "alias-retired", ok: after.detail === "alias retired", detail: "Alias retired." },
    { id: "alias-book", ok: book.ok === true && nextSend.detail === "alias refused", detail: "Retired card wins in the merged book." },
    { id: "saved-key-refused", ok: savedOpen.detail === "inbox file missing" && withInbox.detail === "device key is not in this process", detail: "The alias file and the inbox file did not open the letter." },
    { id: "mailbox-sync", ok: synced.ok === true && synced.letters.length === 2 && again.ok === true && again.letters.length === 2, detail: "Mailbox synced." },
    { id: "mailbox-conflict", ok: clash.detail === "mailbox conflict", detail: "Mailbox conflict refused." },
    { id: "calendar-merge", ok: merged.ok === true && merged.events.length === 2, detail: "Calendar merged." },
    { id: "calendar-conflict", ok: conflict.detail === "calendar conflict", detail: "Calendar conflict refused." },
    { id: "calendar-ics", ok: ics.ok === true && ics.ics.includes("BEGIN:VCALENDAR") && !ics.ics.includes("quantum-note"), detail: "Calendar exported." },
  ];
  const ok = steps.every((step) => step.ok);
  const ms = Date.now() - started;
  return {
    ok,
    steps,
    ms,
    status: ok
      ? `Mail handshake delivered the letter on this device. Kept letter read again from the sealed store. Saved files refused. Alias retired. Mailbox synced. Calendar merged. ${ms} ms. No public mail server.`
      : `Post failed. ${steps.filter((step) => !step.ok).map((step) => step.id).join(", ")}`,
  };
}
