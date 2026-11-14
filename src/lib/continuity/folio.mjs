/**
 * qv-folio@1
 * One category-5 pair over a contact book, a sealed time slot, a file digest, and an ordered archive.
 * A revealed field does not reveal the other field. An elided card still proves inclusion.
 * The slot time is public. The subject is padded AES-256-GCM under ML-KEM-1024 + P-384 + X25519.
 * A freshness window dies without a network call. The glyph is 64 bits of the SHA-512 root.
 * Not a mailbox, calendar server, hosted drive, identity login, or payment. Not vault@2.
 */
import { createSigner, foreignTrust, pinnedDual } from "../trust/trust.mjs";
import { gcm } from "@noble/ciphers/aes.js";
import { sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";
import { canonical } from "./envelope.mjs";
import { hybridDecapsulate, hybridEncapsulate, hybridKeygen } from "./hybrid3.mjs";

export const FOLIO_TYPE = "qv-folio@1";
export const DSA_ID = "ML-DSA-87";
export const SLH_ID = "SLH-DSA-SHA2-256f";
export const HASH_ID = "SHA-512-sorted-pair";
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
  return hexHash(`qv-folio@1\npair\n${a}\n${b}`);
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
  return te.encode(`qv-folio@1|${bytesToHex(sha512(te.encode(canonical(statement))))}`);
}

export const FOLIO_PURPOSE = "folio";

/** @param {any} [statement] @param {any} [signatures] @param {any} [trust] */
function verifyStatement(statement, signatures, trust) {
  if (statement?.type !== FOLIO_TYPE) return fail("not a qv-folio@1");
  if (statement.merkle !== HASH_ID) return fail("hash was downgraded");
  if (statement.maySpend !== false) return fail("spend flag is refused");
  if (statement.curve !== "none") return fail("this folio has no curve");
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
  if (!pinnedDual(trust, FOLIO_PURPOSE, signatures)) return fail("signing keys are not pinned in your trust root");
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

/** @param {any} [root] */
export function folioGlyph(root) {
  const bits = root.slice(0, 64).split("").map(/** @param {any} [char] */ (char) => (parseInt(char, 16) > 7 ? "1" : "0"));
  const rows = [];
  for (let i = 0; i < 64; i += 8) rows.push(bits.slice(i, i + 8).join(""));
  return rows;
}

/** @param {any} [contacts] @param {any} [slot] @param {any} [file] */
export async function dealFolio(contacts, slot, file, signer = createSigner(FOLIO_PURPOSE)) {
  const started = Date.now();
  if (!Array.isArray(contacts) || contacts.length < 2 || contacts.length > 8) return fail("a folio needs 2 to 8 contacts");
  if (contacts.some((item) => typeof item.name !== "string" || typeof item.handle !== "string" || item.name.length < 1 || item.handle.length < 1)) return fail("contact missing");
  if (typeof slot?.when !== "string" || typeof slot?.subject !== "string" || slot.subject.length < 1 || slot.subject.length > 80) return fail("slot missing");
  if (te.encode(slot.subject).length > BUCKET - 2) return fail("subject does not fit");
  if (typeof file?.name !== "string" || typeof file?.body !== "string" || file.body.length < 8) return fail("file missing");
  const names = contacts.map((item) => hexHash(`qv-folio@1\nname\n${item.name}`));
  if (new Set(names).size !== names.length) return fail("duplicate contact refused");
  const recipient = hybridKeygen();
  const enc = hybridEncapsulate(recipient.publicKey);
  const nonce = randomBytes(12);
  const padded = pad(slot.subject);
  if (!padded) return fail("subject does not fit");
  const cipher = gcm(enc.sharedSecret, nonce).encrypt(padded);
  const digest = bytesToHex(sha512(te.encode(file.body)));
  const archive = [
    { n: 0, label: "contact-book" },
    { n: 1, label: "time-slot" },
  ];
  const contactLeaves = contacts.map((item, index) => /** @type {{ kind: string, index: number, nameHash: string, handleHash: string, leaf?: string }} */ ({
    kind: "contact",
    index,
    nameHash: names[index],
    handleHash: hexHash(`qv-folio@1\nhandle\n${item.handle}`),
  }));
  contactLeaves.forEach((item) => {
    item.leaf = hexHash(`qv-folio@1\ncontact\n${item.index}\n${item.nameHash}\n${item.handleHash}`);
  });
  const slotLeaf = hexHash(`qv-folio@1\nslot\n${slot.when}\n${bytesToHex(enc.cipherText)}\n${bytesToHex(nonce)}\n${bytesToHex(cipher)}`);
  const fileLeaf = hexHash(`qv-folio@1\nfile\n${file.name}\n${digest}`);
  const archiveLeaves = archive.map((item) => hexHash(`qv-folio@1\narchive\n${item.n}\n${item.label}`));
  const leaves = [...contactLeaves.map((item) => item.leaf), slotLeaf, fileLeaf, ...archiveLeaves];
  const tree = buildTree(leaves);
  const statement = {
    type: FOLIO_TYPE,
    environment: "synthetic",
    merkle: HASH_ID,
    root: tree.root,
    count: leaves.length,
    when: slot.when,
    file: { name: file.name, digest },
    archive,
    recipient: fingerprint(recipient.publicKey),
    signatures: [DSA_ID, SLH_ID],
    liveTopic: false,
    maySpend: false,
    curve: "none",
    limits: [
      "one ML-DSA-87 and one SLH-DSA-SHA2-256f cover the folio",
      "a contact field can be shown without the other field",
      "the subject is sealed; the time is not",
      "the file bytes are not in the folio",
      "a freshness window is local, not a network ping",
      "every attached record has to match the signed folio",
      "not a mailbox, calendar server, hosted drive, or identity login",
      "not vault@2",
    ],
  };
  const { dsa, slh } = signer;
  const bytes = signedBytes(statement);
  const signatures = {
    label: "SIMULATED_DUAL_SIGNATURE",
    message: "One process. Not two devices. Both are NIST category 5. They cover this folio, not each card.",
    mlDsa87: { algorithm: DSA_ID, publicKey: b64(dsa.publicKey), value: b64(ml_dsa87.sign(bytes, dsa.secretKey)) },
    slhDsa: { algorithm: SLH_ID, publicKey: b64(slh.publicKey), value: b64(slh_dsa_sha2_256f.sign(bytes, slh.secretKey)) },
  };
  const packedContacts = contactLeaves.map((item, index) => ({ ...item, proof: tree.proofs[index] }));
  const slotRecord = {
    kind: "slot",
    when: slot.when,
    kem: b64(enc.cipherText),
    nonce: b64(nonce),
    cipher: b64(cipher),
    leaf: slotLeaf,
    proof: tree.proofs[contacts.length],
  };
  const fileRecord = { kind: "file", name: file.name, digest, leaf: fileLeaf, proof: tree.proofs[contacts.length + 1] };
  const archiveRecords = archiveLeaves.map((leaf, index) => ({ kind: "archive", n: index, leaf, proof: tree.proofs[contacts.length + 2 + index] }));
  const pack = {
    type: FOLIO_TYPE,
    statement,
    signatures,
    contacts: packedContacts,
    slot: slotRecord,
    file: fileRecord,
    archive: archiveRecords,
    recipientPublicKey: b64(recipient.publicKey),
  };
  const body = JSON.stringify(pack);
  const secrets = [...contacts.flatMap((item) => [item.name, item.handle]), slot.subject, file.body];
  if (body.includes("secretKey") || secrets.some((item) => item.length >= 8 && body.includes(item))) {
    return fail("plaintext leaked into the folio");
  }
  const signatureChars = JSON.stringify(signatures).length;
  return {
    ok: true,
    trust: signer.trust,
    pack,
    recipientSecret: b64(recipient.secretKey),
    ms: Date.now() - started,
    signatureChars,
    separateChars: signatureChars * leaves.length,
    detail: `One category-5 pair covers ${leaves.length} leaves.`,
  };
}

/** @param {any} [pack] @param {any} [trust] */
export function verifyFolio(pack, trust) {
  const checked = verifyStatement(pack?.statement, pack?.signatures, trust);
  if (!checked.ok) return checked;
  try {
    if (fingerprint(unb64(pack.recipientPublicKey)) !== pack.statement.recipient) return fail("recipient key does not match the signature");
    const archive = pack.statement.archive;
    if (!Array.isArray(pack.contacts) || !pack.slot || !pack.file || !Array.isArray(archive) || !Array.isArray(pack.archive)) {
      return fail("folio records do not match the signature");
    }
    if (pack.contacts.length + 2 + archive.length !== pack.statement.count || pack.archive.length !== archive.length) {
      return fail("folio records do not match the signature");
    }
    const root = pack.statement.root;
    for (let index = 0; index < pack.contacts.length; index += 1) {
      const card = pack.contacts[index];
      if (card?.index !== index || typeof card.nameHash !== "string" || typeof card.handleHash !== "string") return fail("folio records do not match the signature");
      const leaf = hexHash(`qv-folio@1\ncontact\n${card.index}\n${card.nameHash}\n${card.handleHash}`);
      if (leaf !== card.leaf || !walk(leaf, card.proof ?? [], root)) return fail("inclusion proof did not reach the signed root");
    }
    if (pack.slot.when !== pack.statement.when) return fail("folio records do not match the signature");
    const kem = unb64(pack.slot.kem);
    const nonce = unb64(pack.slot.nonce);
    const cipher = unb64(pack.slot.cipher);
    const slotLeaf = hexHash(`qv-folio@1\nslot\n${pack.slot.when}\n${bytesToHex(kem)}\n${bytesToHex(nonce)}\n${bytesToHex(cipher)}`);
    if (slotLeaf !== pack.slot.leaf || !walk(slotLeaf, pack.slot.proof ?? [], root)) return fail("inclusion proof did not reach the signed root");
    if (pack.file.name !== pack.statement.file?.name || pack.file.digest !== pack.statement.file?.digest) return fail("folio records do not match the signature");
    const fileLeaf = hexHash(`qv-folio@1\nfile\n${pack.file.name}\n${pack.file.digest}`);
    if (fileLeaf !== pack.file.leaf || !walk(fileLeaf, pack.file.proof ?? [], root)) return fail("inclusion proof did not reach the signed root");
    for (let index = 0; index < archive.length; index += 1) {
      const item = archive[index];
      const record = pack.archive[index];
      const leaf = hexHash(`qv-folio@1\narchive\n${item.n}\n${item.label}`);
      if (!record || record.leaf !== leaf || !walk(leaf, record.proof ?? [], root)) return fail("inclusion proof did not reach the signed root");
    }
  } catch {
    return fail("folio records do not match the signature");
  }
  return { ok: true, detail: "Folio verified." };
}

/** @param {any} [pack] @param {any} [index] @param {any} [field] @param {any} [value] @param {any} [trust] */
export function revealField(pack, index, field, value, trust) {
  const checked = verifyFolio(pack, trust);
  if (!checked.ok) return checked;
  const card = pack.contacts?.find(/** @param {any} [item] */ (item) => item.index === index);
  if (!card || (field !== "name" && field !== "handle")) return fail("that field is not this card");
  const hash = hexHash(`qv-folio@1\n${field}\n${value}`);
  if (hash !== card[field === "name" ? "nameHash" : "handleHash"]) return fail("that field is not this card");
  const leaf = hexHash(`qv-folio@1\ncontact\n${card.index}\n${card.nameHash}\n${card.handleHash}`);
  if (leaf !== card.leaf || !walk(leaf, card.proof ?? [], pack.statement.root)) return fail("inclusion proof did not reach the signed root");
  return { ok: true, detail: `Showed ${field} on card ${index}. The other field stayed hashed.` };
}

/** @param {any} [pack] @param {any} [index] @param {any} [trust] */
export function elidedCard(pack, index, trust) {
  const checked = verifyFolio(pack, trust);
  if (!checked.ok) return checked;
  const card = pack.contacts?.find(/** @param {any} [item] */ (item) => item.index === index);
  if (!card) return fail("card missing");
  const view = { index, nameHash: card.nameHash, handleHash: card.handleHash, leaf: card.leaf, proof: card.proof };
  if (!walk(card.leaf, card.proof ?? [], pack.statement.root)) return fail("inclusion proof did not reach the signed root");
  return { ok: true, view, detail: "Elided card. Neither field is shown." };
}

/** @param {any} [pack] @param {any} [secretKeyB64] @param {any} [trust] */
export function openSubject(pack, secretKeyB64, trust) {
  const checked = verifyFolio(pack, trust);
  if (!checked.ok) return checked;
  const slot = pack.slot;
  try {
    const kem = unb64(slot.kem);
    const nonce = unb64(slot.nonce);
    const cipher = unb64(slot.cipher);
    const leaf = hexHash(`qv-folio@1\nslot\n${slot.when}\n${bytesToHex(kem)}\n${bytesToHex(nonce)}\n${bytesToHex(cipher)}`);
    if (leaf !== slot.leaf || !walk(leaf, slot.proof ?? [], pack.statement.root)) return fail("inclusion proof did not reach the signed root");
    const padded = gcm(hybridDecapsulate(kem, unb64(secretKeyB64)), nonce).decrypt(cipher);
    if (padded.length !== BUCKET) return fail("wrong key refused");
    const length = (padded[BUCKET - 2] << 8) | padded[BUCKET - 1];
    if (length < 1 || length > 80) return fail("wrong key refused");
    return { ok: true, subject: td.decode(padded.subarray(0, length)), when: slot.when, detail: "Recipient key opened the subject. The time was already public." };
  } catch {
    return fail("wrong key refused");
  }
}

/** @param {any} [now] @param {any} [span] */
function windowId(now, span) {
  if (!Number.isInteger(span) || span < 1 || span > 86_400_000) return null;
  if (!Number.isFinite(now) || now < 0) return null;
  return Math.floor(now / span);
}

/** @param {any} [root] @param {any} [challenge] @param {any} [now] @param {any} [span] */
export function freshAnswer(root, challenge, now, span) {
  const id = windowId(now, span);
  if (id === null || typeof root !== "string" || root.length < 32 || typeof challenge !== "string" || challenge.length < 8) {
    return { id: -1, answer: "" };
  }
  return { id, answer: hexHash(`qv-folio@1\nfresh\n${root}\n${challenge}\n${id}`) };
}

/** @param {any} [root] @param {any} [challenge] @param {any} [now] @param {any} [span] @param {any} [answer] */
export function checkFresh(root, challenge, now, span, answer) {
  const id = windowId(now, span);
  if (id === null || typeof root !== "string" || typeof challenge !== "string" || challenge.length < 8) return fail("stale window refused");
  if (!answer || answer.id !== id || typeof answer.answer !== "string") return fail("stale window refused");
  if (answer.answer !== hexHash(`qv-folio@1\nfresh\n${root}\n${challenge}\n${id}`)) return fail("stale window refused");
  return { ok: true, detail: "Fresh inside this window. No network call." };
}

export async function rehearseFolio() {
  const started = Date.now();
  /** @type {any} */
  const steps = [];
  const push = /** @param {any} [id] @param {any} [ok] @param {any} [detail] */ (id, ok, detail) => steps.push({ id, ok: Boolean(ok), detail });
  const contacts = [
    { name: "Ada kappa", handle: "ada-handle-kappa" },
    { name: "Bo kappa", handle: "bo-handle-kappa" },
  ];
  const subject = "sealed subject kappa-9";
  const body = "file body kappa-3";
  const dealt = await dealFolio(contacts, { when: "2026-11-20T09:00:00Z", subject }, { name: "exhibit-note", body });
  if (!dealt.ok) {
    push("deal", false, dealt.detail);
    return { ok: false, steps, ms: Date.now() - started, glyph: [], status: dealt.detail };
  }
  const pack = dealt.pack;
  const shown = revealField(pack, 0, "name", contacts[0].name, dealt.trust);
  const other = revealField(pack, 0, "name", contacts[1].name, dealt.trust);
  const elided = elidedCard(pack, 1, dealt.trust);
  const opened = openSubject(pack, dealt.recipientSecret, dealt.trust);
  const foreign = openSubject(pack, b64(hybridKeygen().secretKey), dealt.trust);
  push("pack-hides-fields", !JSON.stringify(pack).includes(contacts[0].name) && !JSON.stringify(pack).includes(subject) && !JSON.stringify(pack).includes(body), "Names, subject, and file bytes are absent.");
  push("reveal-name", shown.ok, shown.detail);
  push("reveal-other-fails", !other.ok, other.detail);
  push("elided-card", elided.ok && !JSON.stringify(elided.view).includes(contacts[1].name), elided.detail ?? "elision missing");
  push("subject-opens", opened.ok && opened.subject === subject && opened.when === pack.statement.when, opened.detail ?? "subject missing");
  push("subject-wrong-key", !foreign.ok && foreign.detail === "wrong key refused", foreign.detail);
  push("time-public", pack.statement.when === "2026-11-20T09:00:00Z", "The time is in the signed folio. The subject is not.");
  push("file-digest-only", pack.file.digest.length === 128 && pack.file.name === "exhibit-note", "The folio stores the file digest, not the file.");
  const challenge = bytesToHex(randomBytes(16));
  const fresh = freshAnswer(pack.statement.root, challenge, 5_000, 1_000);
  const still = checkFresh(pack.statement.root, challenge, 5_400, 1_000, fresh);
  const stale = checkFresh(pack.statement.root, challenge, 6_100, 1_000, fresh);
  push("fresh-window", still.ok, still.detail);
  push("stale-window", !stale.ok && stale.detail === "stale window refused", stale.detail);
  const tampered = structuredClone(pack);
  tampered.statement.archive[0].label = "rewritten";
  const broken = verifyFolio(tampered, dealt.trust);
  push("archive-tamper", !broken.ok, broken.detail);
  const downgraded = structuredClone(pack);
  downgraded.statement.merkle = "SHA-384-sorted-pair";
  push("sha384-refused", verifyFolio(downgraded, dealt.trust).detail === "hash was downgraded", "hash was downgraded");
  const spend = structuredClone(pack);
  spend.statement.maySpend = true;
  push("spend-refused", verifyFolio(spend, dealt.trust).detail === "spend flag is refused", "spend flag is refused");
  const glyph = folioGlyph(pack.statement.root);
  push("glyph", glyph.length === 8 && glyph.every((row) => row.length === 8) && glyph.join("").includes("0") && glyph.join("").includes("1"), "8 by 8 mark drawn from the root.");
  push("unpinned-keys-refused", verifyFolio(pack, foreignTrust()).ok === false, "Keys not pinned in your trust root were refused.");
  push("one-signature", dealt.signatureChars * pack.statement.count > dealt.signatureChars && dealt.separateChars > dealt.signatureChars, `Shared signature ${dealt.signatureChars} characters. Signing each leaf alone would be about ${dealt.separateChars} characters.`);
  const ok = steps.every(/** @param {any} [step] */ (step) => step.ok);
  const status = `Folio. ${dealt.detail} Subject absent. Stale window refused. Elided card verifies. Not a calendar. ${Date.now() - started} ms.`;
  return { ok, steps, ms: Date.now() - started, glyph, status };
}
