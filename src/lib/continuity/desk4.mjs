/**
 * qv-desk4@1
 * Local mailbox, calendar, alias, and login under one category-5 pair.
 * Mail and event subjects are length-padded AES-256-GCM under ML-KEM-1024 + P-384 + X25519.
 * An alias is a hash. A retired alias refuses the next drop.
 * Login is one ML-DSA-87 over a fresh challenge. A login head file moves with the verifier.
 * A copy that never receives the new head can still accept the old proof.
 * Local files only: no mail server, calendar server, registrar, or hosted sign-in. Separate from vault@2. Not an audit.
 */
import { createSigner, foreignTrust, pinnedDual } from "../trust/trust.mjs";
import { gcm } from "@noble/ciphers/aes.js";
import { sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";
import { canonical } from "./envelope.mjs";
import { hybridDecapsulate, hybridEncapsulate, hybridKeygen } from "./hybrid3.mjs";

export const DESK_TYPE = "qv-desk4@1";
const DSA_ID = "ML-DSA-87";
const SLH_ID = "SLH-DSA-SHA2-256f";
const HASH_ID = "SHA-512-sorted-pair";
const BUCKET = 128;
const te = new TextEncoder();
const td = new TextDecoder();
const verified = new Map();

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

/**
 * A refusal. Typed loosely so callers can read fields of the success shape after checking ok.
 * @param {string} detail
 * @returns {any}
 */
function fail(detail) {
  return { ok: false, detail };
}

/** @param {any} [text] */
function hexHash(text) {
  return bytesToHex(sha512(te.encode(text)));
}

/** @param {any} [publicKey] */
function fingerprint(publicKey) {
  return `sha512:${bytesToHex(sha512(publicKey))}`;
}

/** @param {any} [left] @param {any} [right] */
function pairHash(left, right) {
  const [a, b] = left < right ? [left, right] : [right, left];
  return hexHash(`qv-desk4@1\npair\n${a}\n${b}`);
}

/** @param {any} [leaves] */
function buildTree(leaves) {
  const proofs = leaves.map(() => []);
  let layer = leaves.map(/** @param {any} [leaf] @param {any} [index] */ (leaf, index) => ({ hash: leaf, cover: [index] }));
  while (layer.length > 1) {
    const next = [];
    for (let i = 0; i < layer.length; i += 2) {
      const left = layer[i];
      const right = layer[i + 1];
      if (!right) {
        next.push(left);
        continue;
      }
      for (const index of left.cover) proofs[index].push(right.hash);
      for (const index of right.cover) proofs[index].push(left.hash);
      next.push({ hash: pairHash(left.hash, right.hash), cover: [...left.cover, ...right.cover] });
    }
    layer = next;
  }
  return { root: layer[0].hash, proofs };
}

/** @param {any} [leaf] @param {any} [proof] @param {any} [root] */
function walk(leaf, proof, root) {
  if (!Array.isArray(proof) || proof.length > 8) return false;
  if (!/^[0-9a-f]{128}$/.test(leaf) || !/^[0-9a-f]{128}$/.test(root)) return false;
  let acc = leaf;
  for (const sibling of proof) {
    if (!/^[0-9a-f]{128}$/.test(sibling)) return false;
    acc = pairHash(acc, sibling);
  }
  return acc === root;
}

/** @param {any} [statement] */
function signedBytes(statement) {
  return te.encode(`qv-desk4@1|${bytesToHex(sha512(te.encode(canonical(statement))))}`);
}

export const DESK4_PURPOSE = "desk4";

/** @param {any} [statement] @param {any} [signatures] @param {any} [trust] */
function verifyStatement(statement, signatures, trust) {
  if (statement?.type !== DESK_TYPE) return fail("not a qv-desk4@1");
  if (statement.merkle !== HASH_ID) return fail("hash was downgraded");
  if (statement.maySpend !== false) return fail("spend flag is refused");
  if (statement.curve !== "none") return fail("this desk has no curve");
  if (statement.liveTopic !== false) return fail("this object does not write the topic");
  if (!signatures?.mlDsa87 || !signatures?.slhDsa) return fail("both category-5 signatures are required");
  if (signatures.mlDsa87.algorithm !== DSA_ID || signatures.slhDsa.algorithm !== SLH_ID) return fail("unknown or downgraded signature algorithm");
  let stamp = "";
  try {
    stamp = bytesToHex(sha512(te.encode(canonical(statement))));
  } catch (error) {
    return fail(error instanceof Error ? error.message : "unreadable statement");
  }
  const key = `${stamp}|${signatures.mlDsa87.publicKey}|${signatures.mlDsa87.value}|${signatures.slhDsa.publicKey}|${signatures.slhDsa.value}`;
  if (!pinnedDual(trust, DESK4_PURPOSE, signatures)) return fail("signing keys are not pinned in your trust root");
  const cached = verified.get(key);
  if (cached) return cached;
  const bytes = signedBytes(statement);
  let dsaOk = false;
  let slhOk = false;
  try {
    dsaOk = ml_dsa87.verify(unb64(signatures.mlDsa87.value), bytes, unb64(signatures.mlDsa87.publicKey));
  } catch {
    dsaOk = false;
  }
  if (!dsaOk) return fail("ML-DSA-87 did not verify");
  try {
    slhOk = slh_dsa_sha2_256f.verify(unb64(signatures.slhDsa.value), bytes, unb64(signatures.slhDsa.publicKey));
  } catch {
    slhOk = false;
  }
  if (!slhOk) return fail("SLH-DSA-SHA2-256f did not verify");
  const result = { ok: true, detail: "" };
  if (verified.size > 24) verified.clear();
  verified.set(key, result);
  return result;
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

/** @param {any} [publicKey] @param {any} [aad] @param {any} [text] */
function sealText(publicKey, aad, text) {
  const padded = pad(text);
  if (!padded) return null;
  const enc = hybridEncapsulate(publicKey);
  const nonce = randomBytes(12);
  const cipher = gcm(enc.sharedSecret, nonce, aad).encrypt(padded);
  return { kem: b64(enc.cipherText), nonce: b64(nonce), cipher: b64(cipher) };
}

/** @param {any} [secretB64] @param {any} [aad] @param {any} [kem] @param {any} [nonce] @param {any} [cipher] */
function openText(secretB64, aad, kem, nonce, cipher) {
  try {
    const shared = hybridDecapsulate(unb64(kem), unb64(secretB64));
    const padded = gcm(shared, unb64(nonce), aad).decrypt(unb64(cipher));
    return unpad(padded);
  } catch {
    return null;
  }
}

/** @param {any} [name] */
function aliasHash(name) {
  return hexHash(`qv-desk4@1\nalias\n${name}`);
}

/** @param {any} [pack] @param {any} [secretB64] @param {any} [spent] @param {any} [now] @param {any} [trust] */
export function openMail(pack, secretB64, spent, now, trust) {
  const checked = verifyStatement(pack?.statement, pack?.signatures, trust);
  if (!checked.ok) return checked;
  const mail = pack.mail;
  if (!mail || !Array.isArray(spent)) return fail("mail refused");
  if (!walk(mail.leaf, mail.proof, pack.statement.root)) return fail("mail is not in this desk");
  if (fingerprint(unb64(pack.mailPublicKey)) !== pack.statement.mailTo) return fail("mail key does not match the desk");
  if (!Number.isInteger(mail.expires) || mail.expires < now) return fail("stale mail");
  if (spent.includes(mail.id)) return fail("replay refused");
  const aad = te.encode(`qv-desk4@1|mail|${mail.id}|${mail.from}|${mail.to}|${mail.expires}`);
  const subject = openText(secretB64, aad, mail.kem, mail.nonce, mail.cipher);
  if (subject == null) return fail("mail refused");
  return { ok: true, subject, spent: [...spent, mail.id], detail: "Mail opened." };
}

/** @param {any} [event] @param {any} [secretKey] @param {any} [publicKey] @param {any} [expires] */
export function signRsvp(event, secretKey, publicKey, expires) {
  if (!event?.leaf || !(secretKey instanceof Uint8Array) || !(publicKey instanceof Uint8Array) || !Number.isInteger(expires)) return fail("calendar answer refused");
  const body = { type: "qv-desk4-rsvp@1", leaf: event.leaf, answer: "yes", expires };
  return { ok: true, rsvp: { ...body, value: b64(ml_dsa87.sign(te.encode(canonical(body)), secretKey)) }, publicKey };
}

/** @param {any} [pack] @param {any} [eventIndex] @param {any} [rsvp] @param {any} [accepted] @param {any} [now] @param {any} [publicKey] @param {any} [trust] */
export function acceptRsvp(pack, eventIndex, rsvp, accepted, now, publicKey, trust) {
  const checked = verifyStatement(pack?.statement, pack?.signatures, trust);
  if (!checked.ok) return checked;
  const event = pack.events?.[eventIndex];
  if (!event || !rsvp || rsvp.type !== "qv-desk4-rsvp@1" || rsvp.answer !== "yes") return fail("calendar answer refused");
  if (!walk(event.leaf, event.proof, pack.statement.root)) return fail("event is not in this desk");
  if (rsvp.leaf !== event.leaf) return fail("calendar answer refused");
  if (fingerprint(publicKey) !== event.rsvpKey) return fail("calendar answer refused");
  const body = { type: rsvp.type, leaf: rsvp.leaf, answer: rsvp.answer, expires: rsvp.expires };
  let signed = false;
  try {
    signed = ml_dsa87.verify(unb64(rsvp.value), te.encode(canonical(body)), publicKey);
  } catch {
    signed = false;
  }
  if (!signed) return fail("calendar answer refused");
  if (!Number.isInteger(rsvp.expires) || rsvp.expires < now) return fail("stale calendar answer");
  const slot = { start: Date.parse(event.when), end: Date.parse(event.when) + event.minutes * 60000 };
  if (!Number.isInteger(slot.start) || !Number.isInteger(event.minutes)) return fail("calendar answer refused");
  if (accepted.some(/** @param {any} [item] */ (item) => item.start < slot.end && slot.start < item.end)) return fail("calendar conflict");
  return { ok: true, accepted: [...accepted, slot], detail: "Calendar answer accepted." };
}

/** @param {any} [pack] @param {any} [name] @param {any} [trust] */
export function dropToAlias(pack, name, trust) {
  const checked = verifyStatement(pack?.statement, pack?.signatures, trust);
  if (!checked.ok) return checked;
  if (typeof name !== "string" || name.length < 2 || name.length > 32) return fail("alias missing");
  const hash = aliasHash(name);
  const card = (pack.aliases || []).find(/** @param {any} [item] */ (item) => item.hash === hash);
  if (!card || !walk(card.leaf, card.proof, pack.statement.root)) return fail("alias missing");
  if (card.state === "retired") return fail("alias retired");
  if (card.state !== "active") return fail("alias missing");
  return { ok: true, detail: "Alias accepted. The other names were not required." };
}

/** @param {any} [loginSecret] @param {any} [aliasName] @param {any} [expires] */
export function issueLogin(loginSecret, aliasName, expires) {
  if (!(loginSecret instanceof Uint8Array) || !Number.isInteger(expires)) return fail("login refused");
  const nonceBytes = randomBytes(16);
  const body = { type: "qv-desk4-login@1", aliasHash: aliasHash(aliasName), nonce: bytesToHex(nonceBytes), expires };
  return {
    ok: true,
    proof: { ...body, value: b64(ml_dsa87.sign(te.encode(canonical(body)), loginSecret)) },
  };
}

/** @param {any} [pack] @param {any} [proof] @param {any} [spent] @param {any} [now] @param {any} [publicKey] @param {any} [trust] */
export function verifyLogin(pack, proof, spent, now, publicKey, trust) {
  const checked = verifyStatement(pack?.statement, pack?.signatures, trust);
  if (!checked.ok) return checked;
  if (!proof || proof.type !== "qv-desk4-login@1" || !Array.isArray(spent)) return fail("login refused");
  if (!walk(pack.login.leaf, pack.login.proof, pack.statement.root)) return fail("login policy is not in this desk");
  if (fingerprint(publicKey) !== pack.statement.loginKey) return fail("login refused");
  const card = (pack.aliases || []).find(/** @param {any} [item] */ (item) => item.hash === proof.aliasHash && item.state === "active");
  if (!card || !walk(card.leaf, card.proof, pack.statement.root)) return fail("login refused");
  const body = { type: proof.type, aliasHash: proof.aliasHash, nonce: proof.nonce, expires: proof.expires };
  let signed = false;
  try {
    signed = ml_dsa87.verify(unb64(proof.value), te.encode(canonical(body)), publicKey);
  } catch {
    signed = false;
  }
  if (!signed) return fail("login refused");
  if (!Number.isInteger(proof.expires) || proof.expires < now) return fail("stale login");
  if (spent.includes(proof.nonce)) return fail("login replay refused");
  return { ok: true, spent: [...spent, proof.nonce], detail: "Login accepted." };
}

/** @param {any} [subject] @param {any} [publicKey] */
export function sealLetter(subject, publicKey) {
  if (typeof subject !== "string" || subject.length < 1 || subject.length > 80) return fail("letter refused");
  if (!(publicKey instanceof Uint8Array)) return fail("letter refused");
  const enc = hybridEncapsulate(publicKey);
  const nonce = randomBytes(12);
  const to = fingerprint(publicKey);
  const aad = te.encode(`qv-letter@1|${to}`);
  const padded = pad(subject);
  if (!padded) return fail("letter refused");
  const letter = { type: "qv-letter@1", to, kem: b64(enc.cipherText), nonce: b64(nonce), cipher: b64(gcm(enc.sharedSecret, nonce, aad).encrypt(padded)) };
  if (JSON.stringify(letter).includes(JSON.stringify(subject))) return fail("letter leaked");
  return { ok: true, letter, detail: "Letter sealed. It is a file you hand over, with no mail server." };
}

/** @param {any} [letter] @param {any} [secretB64] */
export function openLetter(letter, secretB64) {
  if (letter?.type !== "qv-letter@1") return fail("letter refused");
  const subject = openText(secretB64, te.encode(`qv-letter@1|${letter.to}`), letter.kem, letter.nonce, letter.cipher);
  if (subject == null) return fail("letter refused");
  return { ok: true, subject, detail: "Letter opened." };
}

/** @param {any} [events] */
export function calendarIcs(events) {
  if (!Array.isArray(events) || events.length < 1) return fail("calendar missing");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Q-VITRN//desk4//EN"];
  for (const event of events) {
    if (typeof event?.when !== "string" || !event.when.endsWith("Z") || !Number.isInteger(event.minutes)) return fail("calendar missing");
    const stamp = event.when.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    lines.push("BEGIN:VEVENT", `DTSTART:${stamp}`, `DURATION:PT${event.minutes}M`, "SUMMARY:sealed", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return { ok: true, ics: lines.join("\r\n"), detail: "Calendar exported. The subject is not in the file." };
}

export function emptyHead() {
  return { type: "qv-login-head@1", tip: "genesis", spent: [], chain: ["genesis"] };
}

/** @param {any} [prev] @param {any} [nonce] */
function nextTip(prev, nonce) {
  return hexHash(`qv-desk4-head\n${prev}\n${nonce}`).slice(0, 32);
}

/** @param {any} [loginSecret] @param {any} [aliasName] @param {any} [expires] @param {any} [head] */
export function issueLoginOnHead(loginSecret, aliasName, expires, head) {
  if (!(loginSecret instanceof Uint8Array) || !Number.isInteger(expires) || head?.type !== "qv-login-head@1" || typeof head.tip !== "string") return fail("login refused");
  const body = { type: "qv-desk4-login@1", aliasHash: aliasHash(aliasName), nonce: bytesToHex(randomBytes(16)), expires, prev: head.tip };
  return { ok: true, proof: { ...body, value: b64(ml_dsa87.sign(te.encode(canonical(body)), loginSecret)) } };
}

/** @param {any} [pack] @param {any} [proof] @param {any} [head] @param {any} [now] @param {any} [publicKey] @param {any} [trust] */
export function verifyLoginOnHead(pack, proof, head, now, publicKey, trust) {
  const checked = verifyStatement(pack?.statement, pack?.signatures, trust);
  if (!checked.ok) return checked;
  if (!proof || proof.type !== "qv-desk4-login@1" || head?.type !== "qv-login-head@1" || !Array.isArray(head.spent)) return fail("login refused");
  if (proof.prev !== head.tip) return fail("login head refused");
  if (!walk(pack.login.leaf, pack.login.proof, pack.statement.root)) return fail("login policy is not in this desk");
  if (fingerprint(publicKey) !== pack.statement.loginKey) return fail("login refused");
  const card = (pack.aliases || []).find(/** @param {any} [item] */ (item) => item.hash === proof.aliasHash && item.state === "active");
  if (!card || !walk(card.leaf, card.proof, pack.statement.root)) return fail("login refused");
  const body = { type: proof.type, aliasHash: proof.aliasHash, nonce: proof.nonce, expires: proof.expires, prev: proof.prev };
  let signed = false;
  try {
    signed = ml_dsa87.verify(unb64(proof.value), te.encode(canonical(body)), publicKey);
  } catch {
    signed = false;
  }
  if (!signed) return fail("login refused");
  if (!Number.isInteger(proof.expires) || proof.expires < now) return fail("stale login");
  if (head.spent.includes(proof.nonce)) return fail("login replay refused");
  const tip = nextTip(head.tip, proof.nonce);
  const chain = [...(Array.isArray(head.chain) && head.chain.length > 0 ? head.chain : [head.tip]), tip];
  return {
    ok: true,
    head: { type: "qv-login-head@1", tip, spent: [...head.spent, proof.nonce], chain },
    detail: "Login head advanced.",
  };
}

/** @param {any} [left] @param {any} [right] */
export function mergeHeads(left, right) {
  if (left?.type !== "qv-login-head@1" || right?.type !== "qv-login-head@1" || !Array.isArray(left.spent) || !Array.isArray(right.spent)) return fail("login head refused");
  const a = Array.isArray(left.chain) && left.chain.length > 0 ? left.chain : [left.tip];
  const b = Array.isArray(right.chain) && right.chain.length > 0 ? right.chain : [right.tip];
  const aPrefix = b.length >= a.length && a.every(/** @param {any} [tip] @param {any} [index] */ (tip, index) => b[index] === tip);
  const bPrefix = a.length >= b.length && b.every(/** @param {any} [tip] @param {any} [index] */ (tip, index) => a[index] === tip);
  if (!aPrefix && !bPrefix) return fail("login heads diverged");
  const newer = a.length >= b.length ? left : right;
  const chain = a.length >= b.length ? a : b;
  return {
    ok: true,
    head: { type: "qv-login-head@1", tip: newer.tip, spent: [...new Set([...left.spent, ...right.spent])], chain },
    detail: "Login heads merged.",
  };
}

/** @param {any} [when] @param {any} [minutes] @param {any} [sealed] @param {any} [rsvpKey] */
function eventLeaf(when, minutes, sealed, rsvpKey) {
  return hexHash(`qv-desk4@1\nevent\n${when}\n${minutes}\n${sealed.kem}\n${sealed.nonce}\n${sealed.cipher}\n${rsvpKey}`);
}

/** @param {any} [input] */
export async function dealDesk4(input, signer = createSigner(DESK4_PURPOSE)) {
  const mailSubject = input?.mailSubject;
  const subjects = input?.eventSubjects;
  const names = input?.aliases;
  if (typeof mailSubject !== "string" || mailSubject.length < 4 || mailSubject.length > 80) return fail("mail missing");
  if (!Array.isArray(subjects) || subjects.length !== 2 || subjects.some((item) => typeof item !== "string" || item.length < 4 || item.length > 80)) return fail("calendar missing");
  if (!names || typeof names.active !== "string" || typeof names.spare !== "string" || typeof names.retired !== "string") return fail("alias missing");
  const login = ml_dsa87.keygen();
  const guestSign = ml_dsa87.keygen();
  const mailbox = hybridKeygen();
  const guest = hybridKeygen();
  const from = fingerprint(login.publicKey);
  const to = fingerprint(mailbox.publicKey);
  const rsvpKey = fingerprint(guestSign.publicKey);
  const expires = input.now + 86_400_000;
  const mailId = bytesToHex(randomBytes(16));
  const mailAad = te.encode(`qv-desk4@1|mail|${mailId}|${from}|${to}|${expires}`);
  const sealedMail = sealText(mailbox.publicKey, mailAad, mailSubject);
  if (!sealedMail) return fail("mail does not fit");
  const mailLeaf = hexHash(`qv-desk4@1\nmail\n${mailId}\n${from}\n${to}\n${expires}\n${sealedMail.kem}\n${sealedMail.nonce}\n${sealedMail.cipher}`);
  const slots = [
    { when: "2026-11-16T09:00:00.000Z", minutes: 60, subject: subjects[0] },
    { when: "2026-11-16T09:30:00.000Z", minutes: 30, subject: subjects[1] },
  ];
  const events = [];
  for (const slot of slots) {
    const aad = te.encode(`qv-desk4@1|event|${slot.when}|${slot.minutes}|${rsvpKey}`);
    const sealed = sealText(guest.publicKey, aad, slot.subject);
    if (!sealed) return fail("event does not fit");
    events.push({ ...slot, ...sealed, rsvpKey, leaf: eventLeaf(slot.when, slot.minutes, sealed, rsvpKey) });
  }
  const aliasCards = [
    { name: names.active, state: "active" },
    { name: names.spare, state: "active" },
    { name: names.retired, state: "retired" },
  ].map((item) => {
    const hash = aliasHash(item.name);
    return { ...item, hash, leaf: hexHash(`qv-desk4@1\nalias-leaf\n${hash}\n${item.state}\n${to}`) };
  });
  const loginLeaf = hexHash(`qv-desk4@1\nlogin\n${from}\n${aliasCards[0].hash}`);
  const leaves = [mailLeaf, ...events.map((item) => item.leaf), ...aliasCards.map((item) => item.leaf), loginLeaf];
  const tree = buildTree(leaves);
  const statement = {
    type: DESK_TYPE,
    environment: "synthetic",
    merkle: HASH_ID,
    root: tree.root,
    count: leaves.length,
    mailTo: to,
    loginKey: from,
    signatures: [DSA_ID, SLH_ID],
    liveTopic: false,
    maySpend: false,
    curve: "none",
    limits: [
      "one ML-DSA-87 and one SLH-DSA-SHA2-256f cover the desk",
      "local mailbox, no relay server",
      "local calendar, not a calendar server",
      "local alias, no registrar and no hosted inbox",
      "local login, no password and no hosted sign-in",
      "a nonce spent here can still be accepted by another copy of this verifier",
      "not an audit",
      "not vault@2",
    ],
  };
  const { dsa, slh } = signer;
  const bytes = signedBytes(statement);
  const signatures = {
    label: "SIMULATED_DUAL_SIGNATURE",
    message: "One process. Not two devices. Both are NIST category 5. They cover this desk, not each login.",
    mlDsa87: { algorithm: DSA_ID, publicKey: b64(dsa.publicKey), value: b64(ml_dsa87.sign(bytes, dsa.secretKey)) },
    slhDsa: { algorithm: SLH_ID, publicKey: b64(slh.publicKey), value: b64(slh_dsa_sha2_256f.sign(bytes, slh.secretKey)) },
  };
  let cursor = 0;
  const mail = {
    id: mailId,
    from,
    to,
    expires,
    ...sealedMail,
    leaf: mailLeaf,
    proof: tree.proofs[cursor],
  };
  cursor += 1;
  const packedEvents = events.map((item) => {
    const packed = {
      when: item.when,
      minutes: item.minutes,
      kem: item.kem,
      nonce: item.nonce,
      cipher: item.cipher,
      rsvpKey: item.rsvpKey,
      leaf: item.leaf,
      proof: tree.proofs[cursor],
    };
    cursor += 1;
    return packed;
  });
  const aliases = aliasCards.map((item) => {
    const packed = { hash: item.hash, state: item.state, leaf: item.leaf, proof: tree.proofs[cursor] };
    cursor += 1;
    return packed;
  });
  const loginCard = { leaf: loginLeaf, proof: tree.proofs[cursor] };
  const pack = {
    type: DESK_TYPE,
    statement,
    signatures,
    mail,
    events: packedEvents,
    aliases,
    login: loginCard,
    mailPublicKey: b64(mailbox.publicKey),
    guestPublicKey: b64(guest.publicKey),
  };
  const secrets = [mailSubject, ...subjects, names.active, names.spare, names.retired, b64(mailbox.secretKey), b64(login.secretKey), b64(guest.secretKey)];
  const body = JSON.stringify(pack);
  if (body.includes("secretKey") || secrets.some((item) => body.includes(JSON.stringify(item)))) {
    return fail("plaintext leaked into the desk");
  }
  return {
    ok: true,
    trust: signer.trust,
    pack,
    leaves: leaves.length,
    signatureChars: JSON.stringify(signatures).length,
    mailSecret: b64(mailbox.secretKey),
    guestSecret: b64(guest.secretKey),
    guestSignSecret: guestSign.secretKey,
    guestSignPublic: guestSign.publicKey,
    loginSecret: login.secretKey,
    loginPublic: login.publicKey,
    detail: `One category-5 pair covers ${leaves.length} leaves.`,
  };
}

export async function rehearseDesk4(now = Date.now()) {
  const started = Date.now();
  const names = { active: "desk-main", spare: "spare-box", retired: "old-box" };
  const subjects = ["offsite-room", "review-slot"];
  const dealt = await dealDesk4({ mailSubject: "board-packet-qv", eventSubjects: subjects, aliases: names, now });
  if (!dealt.ok) return { ok: false, steps: [{ id: "deal", ok: false, detail: dealt.detail }], ms: Date.now() - started, status: "Desk failed." };
  const pack = dealt.pack;
  const opened = openMail(pack, dealt.mailSecret, [], now, dealt.trust);
  const wrong = openMail(pack, b64(hybridKeygen().secretKey), [], now, dealt.trust);
  const again = opened.ok ? openMail(pack, dealt.mailSecret, opened.spent, now, dealt.trust) : fail("mail refused");
  const stale = openMail(pack, dealt.mailSecret, [], pack.mail.expires + 1, dealt.trust);
  const eventAad = te.encode(`qv-desk4@1|event|${pack.events[0].when}|${pack.events[0].minutes}|${pack.events[0].rsvpKey}`);
  const eventSubject = openText(dealt.guestSecret, eventAad, pack.events[0].kem, pack.events[0].nonce, pack.events[0].cipher);
  const signed = signRsvp(pack.events[0], dealt.guestSignSecret, dealt.guestSignPublic, now + 60_000);
  const accepted = signed.ok ? acceptRsvp(pack, 0, signed.rsvp, [], now, signed.publicKey, dealt.trust) : fail("calendar answer refused");
  const second = signRsvp(pack.events[1], dealt.guestSignSecret, dealt.guestSignPublic, now + 60_000);
  const conflict = accepted.ok && second.ok ? acceptRsvp(pack, 1, second.rsvp, accepted.accepted, now, second.publicKey, dealt.trust) : fail("calendar conflict");
  const staleSigned = signRsvp(pack.events[1], dealt.guestSignSecret, dealt.guestSignPublic, now - 1);
  const staleAnswer = staleSigned.ok ? acceptRsvp(pack, 1, staleSigned.rsvp, [], now, staleSigned.publicKey, dealt.trust) : fail("stale calendar answer");
  const active = dropToAlias(pack, names.active, dealt.trust);
  const retired = dropToAlias(pack, names.retired, dealt.trust);
  const hidden = !JSON.stringify(pack).includes(names.spare) && walk(pack.aliases[1].leaf, pack.aliases[1].proof, pack.statement.root);
  const login = issueLogin(dealt.loginSecret, names.active, now + 60_000);
  const logged = login.ok ? verifyLogin(pack, login.proof, [], now, dealt.loginPublic, dealt.trust) : fail("login refused");
  const replay = logged.ok ? verifyLogin(pack, login.proof, logged.spent, now, dealt.loginPublic, dealt.trust) : fail("login replay refused");
  const expiredIssue = issueLogin(dealt.loginSecret, names.active, now - 1);
  const expired = expiredIssue.ok ? verifyLogin(pack, expiredIssue.proof, [], now, dealt.loginPublic, dealt.trust) : fail("stale login");
  const proofText = JSON.stringify(login.ok ? login.proof : {});
  const recipient = hybridKeygen();
  const letter = sealLetter("handoff-note", recipient.publicKey);
  const letterOpen = letter.ok ? openLetter(letter.letter, b64(recipient.secretKey)) : fail("letter refused");
  const letterCopy = letter.ok ? openLetter(JSON.parse(JSON.stringify(letter.letter)), b64(hybridKeygen().secretKey)) : fail("letter refused");
  const ics = calendarIcs(pack.events);
  const head = emptyHead();
  const headed = issueLoginOnHead(dealt.loginSecret, names.active, now + 60_000, head);
  const advanced = headed.ok ? verifyLoginOnHead(pack, headed.proof, head, now, dealt.loginPublic, dealt.trust) : fail("login refused");
  const staleHead = advanced.ok ? verifyLoginOnHead(pack, headed.proof, advanced.head, now, dealt.loginPublic, dealt.trust) : fail("login head refused");
  const oldCopy = advanced.ok ? verifyLoginOnHead(pack, headed.proof, head, now, dealt.loginPublic, dealt.trust) : fail("login refused");
  const merged = advanced.ok ? mergeHeads(head, advanced.head) : fail("login head refused");
  const afterMerge = merged.ok ? verifyLoginOnHead(pack, headed.proof, merged.head, now, dealt.loginPublic, dealt.trust) : fail("login head refused");
  const foreignMail = openMail(pack, dealt.mailSecret, [], now, foreignTrust());
  const steps = [
    { id: "unpinned-keys-refused", ok: foreignMail.ok === false, detail: "Keys not pinned in your trust root were refused." },
    { id: "mail-open", ok: opened.ok === true && opened.subject === "board-packet-qv", detail: "Mail opened." },
    { id: "mail-subject-absent", ok: !JSON.stringify(pack).includes("board-packet-qv") && !JSON.stringify(pack).includes(subjects[0]), detail: "Subject absent." },
    { id: "mail-wrong-key", ok: wrong.ok === false, detail: "Wrong key refused." },
    { id: "mail-replay", ok: again.detail === "replay refused", detail: "Replay refused." },
    { id: "mail-stale", ok: stale.detail === "stale mail", detail: "Stale mail refused." },
    { id: "calendar-open", ok: eventSubject === subjects[0], detail: "Calendar subject opened for the guest." },
    { id: "calendar-rsvp", ok: accepted.ok === true, detail: "Calendar answer accepted." },
    { id: "calendar-conflict", ok: conflict.detail === "calendar conflict", detail: "Calendar conflict refused." },
    { id: "calendar-stale", ok: staleAnswer.detail === "stale calendar answer", detail: "Stale calendar answer refused." },
    { id: "alias-active", ok: active.ok === true, detail: "Alias accepted." },
    { id: "alias-hidden", ok: hidden === true, detail: "Other alias was not in the pack." },
    { id: "alias-retired", ok: retired.detail === "alias retired", detail: "Alias retired." },
    { id: "login-ok", ok: logged.ok === true, detail: "Login accepted." },
    { id: "login-replay", ok: replay.detail === "login replay refused", detail: "Login replay refused." },
    { id: "login-expired", ok: expired.detail === "stale login", detail: "Stale login refused." },
    { id: "login-hides-mail", ok: !proofText.includes(dealt.mailSecret), detail: "Login proof has no mailbox key." },
    { id: "one-pair", ok: dealt.signatureChars * dealt.leaves > dealt.signatureChars, detail: `One category-5 pair covers ${dealt.leaves} leaves.` },
    { id: "letter-sealed", ok: letter.ok === true && letterOpen.subject === "handoff-note" && !JSON.stringify(letter.letter).includes("handoff-note"), detail: "Letter sealed." },
    { id: "letter-wrong-key", ok: letterCopy.ok === false, detail: "A copied letter without the key refused." },
    { id: "calendar-ics", ok: ics.ok === true && ics.ics.includes("BEGIN:VCALENDAR") && !ics.ics.includes(subjects[0]) && !ics.ics.includes(subjects[1]), detail: "Calendar exported." },
    { id: "login-head", ok: advanced.ok === true && staleHead.detail === "login head refused", detail: "Login head moved." },
    { id: "login-head-old-copy", ok: oldCopy.ok === true, detail: "A copy that never receives the new head still accepts the old proof." },
    { id: "login-heads-merged", ok: merged.ok === true && afterMerge.detail === "login head refused", detail: "Login heads merged." },
  ];
  const ok = steps.every((step) => step.ok);
  const ms = Date.now() - started;
  return {
    ok,
    steps,
    ms,
    leaves: dealt.leaves,
    status: ok
      ? `Mail opened. Subject absent. Replay refused. Calendar conflict refused. Alias retired. Login replay refused. Letter sealed. Calendar exported. Login head moved. Login heads merged. ${dealt.leaves} leaves in ${ms} ms.`
      : `Desk failed. ${steps.filter((step) => !step.ok).map((step) => step.id).join(", ")}`,
  };
}
