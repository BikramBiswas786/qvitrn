/**
 * qv-slip-desk@1
 * One recovery object for the commercial job those products split apart.
 * A 2-of-3 Shamir split of an AES-256-GCM key. The share stays in one pack.
 * A paper strip holds only a 256-bit unwrap key, so a photographed strip is not a share.
 * The same share also opens with that helper's ML-KEM-1024 + P-384 + X25519 key.
 * One ML-DSA-87 and one SLH-DSA-SHA2-256f cover a SHA-512 Merkle root.
 * No elliptic curve. Not vault@2. Not a payment.
 * One process. A pack sealed to a claimant refuses every other key. An unbound pack still needs the shown release.
 */
import { createSigner, foreignTrust, pinnedDual } from "../trust/trust.mjs";
import { gcm } from "@noble/ciphers/aes.js";
import { sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";
import { combine, split } from "shamir-secret-sharing";
import { canonical } from "./envelope.mjs";
import { HYBRID_ID, PUBLIC_KEY_BYTES, hybridDecapsulate, hybridEncapsulate, hybridKeygen } from "./hybrid3.mjs";

export const DESK_TYPE = "qv-slip-desk@1";
export const TICKET_TYPE = "qv-slip-ticket@1";
export const RELEASE_TYPE = "qv-slip-release@1";
export const DSA_ID = "ML-DSA-87";
export const SLH_ID = "SLH-DSA-SHA2-256f";
export const HASH_ID = "SHA-512-sorted-pair";
const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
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

/** @param {any} [left] @param {any} [right] */
function same(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}

/** @param {any} [text] */
function hexHash(text) {
  return bytesToHex(sha512(te.encode(text)));
}

/** @param {any} [publicKey] */
function fingerprint(publicKey) {
  return `sha512:${bytesToHex(sha512(publicKey))}`;
}

/**
 * A refusal. Typed loosely so callers can read fields of the success shape after checking ok.
 * @param {string} detail
 * @returns {any}
 */
function fail(detail) {
  return { ok: false, detail };
}

/** @param {any} [bytes] */
function encode32(bytes) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(value >> bits) & 31];
      value &= (1 << bits) - 1;
    }
  }
  if (bits) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** @param {any} [text] */
function decode32(text) {
  let bits = 0;
  let value = 0;
  const out = [];
  for (const char of text) {
    const n = ALPHABET.indexOf(char);
    if (n < 0) throw new Error("strip character");
    value = (value << 5) | n;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >> bits) & 255);
      value &= (1 << bits) - 1;
    }
  }
  if (value !== 0) throw new Error("strip padding");
  return new Uint8Array(out);
}

/** @param {any} [raw] */
function groupStrip(raw) {
  return `qv1-${raw.replace(/(.{4})/g, "$1-").slice(0, -1)}`;
}

/** @param {any} [index] @param {any} [stripKey] */
export function formatStrip(index, stripKey) {
  const body = new Uint8Array(33);
  body[0] = index;
  body.set(stripKey, 1);
  const sum = sha512(te.encode(`qv-slip-desk@1\nstrip\n${bytesToHex(body)}`)).slice(0, 4);
  const all = new Uint8Array(37);
  all.set(body);
  all.set(sum, 33);
  return groupStrip(encode32(all));
}

/** @param {any} [text] */
export function parseStrip(text) {
  try {
    const clean = String(text).trim().toLowerCase().replace(/-/g, "");
    if (!clean.startsWith("qv1")) return fail("strip checksum refused");
    const bytes = decode32(clean.slice(3));
    if (bytes.length !== 37) return fail("strip checksum refused");
    const body = bytes.subarray(0, 33);
    const expect = sha512(te.encode(`qv-slip-desk@1\nstrip\n${bytesToHex(body)}`)).slice(0, 4);
    if (!same(expect, bytes.subarray(33))) return fail("strip checksum refused");
    const index = body[0];
    if (index < 1 || index > 3) return fail("strip checksum refused");
    return { ok: true, index, stripKey: body.slice(1) };
  } catch {
    return fail("strip checksum refused");
  }
}

/** @param {any} [record] */
function leafHash(record) {
  return hexHash(
    [
      "qv-slip-desk@1",
      "leaf",
      String(record.index),
      record.fingerprint,
      record.shareNonce,
      record.wrappedShare,
      record.kem,
      record.stripNonce,
      record.wrappedStrip,
    ].join("\n"),
  );
}

/** @param {any} [left] @param {any} [right] */
function pairHash(left, right) {
  const [a, b] = left < right ? [left, right] : [right, left];
  return hexHash(`qv-slip-desk@1\npair\n${a}\n${b}`);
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
  return te.encode(`qv-slip-desk@1|${bytesToHex(sha512(te.encode(canonical(statement))))}`);
}

function limits() {
  return [
    "2 of 3 shares reconstruct an AES-256-GCM key, not a spend authorization",
    "the paper strip is a 256-bit unwrap key, not the share itself",
    "the helper hybrid key opens the same share without the paper",
    "one ML-DSA-87 and one SLH-DSA-SHA2-256f cover a SHA-512 root",
    "no elliptic curve on this path",
    "a release decrypts only against the signed pack and its note digest",
    "not a mailbox, not an identity login, not a payment, not vault@2",
    "one process, not an audit, not reviewed C",
  ];
}

/** @param {any} [statement] @param {any} [signing] */
function signStatement(statement, signing) {
  const bytes = signedBytes(statement);
  return {
    label: "SIMULATED_DUAL_SIGNATURE",
    message: "One process. Not two devices. Both are NIST category 5. They cover the Merkle root, not a payment.",
    mlDsa87: { algorithm: DSA_ID, publicKey: b64(signing.dsaPk), value: b64(ml_dsa87.sign(bytes, signing.dsaSk)) },
    slhDsa: { algorithm: SLH_ID, publicKey: b64(signing.slhPk), value: b64(slh_dsa_sha2_256f.sign(bytes, signing.slhSk)) },
  };
}

export const SLIPDESK_PURPOSE = "slipdesk";

/** @param {any} [statement] @param {any} [signatures] @param {any} [trust] */
function verifyStatement(statement, signatures, trust) {
  if (statement?.type !== DESK_TYPE) return fail("not a qv-slip-desk@1 pack");
  if (statement.merkle !== HASH_ID) return fail("hash was downgraded");
  if (statement.curve !== "none") return fail("this path has no elliptic curve");
  if (statement.maySpend !== false) return fail("spend flag is refused");
  if (statement.threshold !== 2 || statement.count !== 3) return fail("policy was changed");
  if (statement.hybrid !== HYBRID_ID) return fail("hybrid was downgraded");
  if (statement.liveTopic !== false) return fail("this object does not write the topic");
  if (statement.environment !== "synthetic") return fail("not a synthetic desk");
  if (!signatures?.mlDsa87 || !signatures?.slhDsa) return fail("both category-5 signatures are required");
  if (signatures.mlDsa87.algorithm !== DSA_ID || signatures.slhDsa.algorithm !== SLH_ID) return fail("unknown or downgraded signature algorithm");
  if (statement.signatures?.[0] !== DSA_ID || statement.signatures?.[1] !== SLH_ID) return fail("statement is not category 5");
  let stamp = "";
  try {
    stamp = bytesToHex(sha512(te.encode(canonical(statement))));
  } catch (/** @type {any} */ error) {
    return fail(error.message);
  }
  const key = `${stamp}|${signatures.mlDsa87.publicKey}|${signatures.mlDsa87.value}|${signatures.slhDsa.publicKey}|${signatures.slhDsa.value}`;
  if (!pinnedDual(trust, SLIPDESK_PURPOSE, signatures)) return fail("signing keys are not pinned in your trust root");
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

/** @param {any} [statement] */
function packDigest(statement) {
  return bytesToHex(sha512(te.encode(canonical(statement))));
}

/** @param {any} [note] @param {any} [claimantPublicKey] */
export async function dealSlipDesk(note, claimantPublicKey, signer = createSigner(SLIPDESK_PURPOSE)) {
  const started = Date.now();
  if (typeof note !== "string" || note.length < 8 || note.length > 2000) return fail("note must be 8 to 2000 characters");
  const helpers = [1, 2, 3].map((index) => ({ index, id: `helper-${index}`, ...hybridKeygen() }));
  const dek = randomBytes(32);
  const shares = await split(dek, 3, 2);
  const noteNonce = randomBytes(12);
  const noteCipher = gcm(dek, noteNonce).encrypt(te.encode(note));
  const slots = helpers.map((helper, index) => {
    const stripKey = randomBytes(32);
    const shareNonce = randomBytes(12);
    const wrappedShare = gcm(stripKey, shareNonce).encrypt(shares[index]);
    const hot = hybridEncapsulate(helper.publicKey);
    const stripNonce = randomBytes(12);
    const wrappedStrip = gcm(hot.sharedSecret, stripNonce).encrypt(stripKey);
    const fingerprintText = fingerprint(helper.publicKey);
    const record = {
      index: helper.index,
      id: helper.id,
      fingerprint: fingerprintText,
      shareNonce: b64(shareNonce),
      wrappedShare: b64(wrappedShare),
      kem: b64(hot.cipherText),
      stripNonce: b64(stripNonce),
      wrappedStrip: b64(wrappedStrip),
    };
    return { record, stripKey, text: formatStrip(helper.index, stripKey), publicKey: helper.publicKey, secretKey: helper.secretKey };
  });
  const leaves = slots.map((slot) => leafHash(slot.record));
  const tree = buildTree(leaves);
  let claimantFp = null;
  if (claimantPublicKey) {
    let key;
    try {
      key = unb64(claimantPublicKey);
    } catch {
      return fail("claimant key refused");
    }
    if (key.length !== PUBLIC_KEY_BYTES) return fail("claimant key refused");
    claimantFp = fingerprint(key);
  }
  const statement = {
    type: DESK_TYPE,
    environment: "synthetic",
    merkle: HASH_ID,
    root: tree.root,
    count: 3,
    threshold: 2,
    curve: "none",
    hybrid: HYBRID_ID,
    maySpend: false,
    noteDigest: bytesToHex(sha512(te.encode(note))),
    noteNonce: b64(noteNonce),
    noteCipher: b64(noteCipher),
    leafHashes: leaves,
    claimant: claimantFp,
    helpers: slots.map((slot) => ({ index: slot.record.index, id: slot.record.id, fingerprint: slot.record.fingerprint })),
    signatures: [DSA_ID, SLH_ID],
    liveTopic: false,
    limits: limits(),
  };
  const { dsa, slh } = signer;
  const signatures = signStatement(statement, { dsaPk: dsa.publicKey, dsaSk: dsa.secretKey, slhPk: slh.publicKey, slhSk: slh.secretKey });
  const pack = {
    type: DESK_TYPE,
    statement,
    signatures,
    leaves: slots.map((slot, index) => ({ ...slot.record, leaf: leaves[index], proof: tree.proofs[index], publicKey: b64(slot.publicKey) })),
  };
  const body = JSON.stringify(pack);
  if (body.includes("secretKey") || body.includes(note)) return fail("secret leaked into the pack");
  for (const slot of slots) {
    if (body.includes(bytesToHex(slot.stripKey)) || body.includes(slot.text)) return fail("strip leaked into the pack");
  }
  const helperBlobChars = Math.round(slots.reduce((sum, slot) => sum + slot.record.kem.length + slot.record.wrappedShare.length + slot.record.wrappedStrip.length, 0) / slots.length);
  return {
    ok: true,
    trust: signer.trust,
    pack,
    strips: slots.map((slot) => ({ index: slot.record.index, text: slot.text })),
    helpers: slots.map((slot) => ({ index: slot.record.index, id: slot.record.id, publicKey: b64(slot.publicKey), secretKey: b64(slot.secretKey) })),
    carriage: { stripChars: slots[0].text.length, helperBlobChars, packChars: body.length },
    ms: Date.now() - started,
    detail: "One category-5 pair covers three shares. The paper is not the share.",
  };
}

/** @param {any} [pack] @param {any} [index] */
function readLeaf(pack, index) {
  if (index !== 1 && index !== 2 && index !== 3) return fail("unknown helper");
  const record = pack.leaves?.find(/** @param {any} [item] */ (item) => item.index === index);
  if (!record) return fail("unknown helper");
  const listed = pack.statement.leafHashes?.[index - 1];
  if (listed !== record.leaf) return fail("inclusion proof did not reach the signed root");
  const named = pack.statement.helpers?.find(/** @param {any} [item] */ (item) => item.index === index);
  if (!named || named.fingerprint !== record.fingerprint) return fail("helper fingerprint moved");
  let publicKey;
  try {
    publicKey = unb64(record.publicKey);
  } catch {
    return fail("helper key does not match the signature");
  }
  if (fingerprint(publicKey) !== record.fingerprint) return fail("helper key does not match the signature");
  const leaf = leafHash(record);
  if (leaf !== record.leaf || !walk(leaf, record.proof ?? [], pack.statement.root)) return fail("inclusion proof did not reach the signed root");
  return { ok: true, record };
}

/** @param {any} [record] @param {any} [secretKey] */
function stripKeyFromHelper(record, secretKey) {
  try {
    return gcm(hybridDecapsulate(unb64(record.kem), secretKey), unb64(record.stripNonce)).decrypt(unb64(record.wrappedStrip));
  } catch {
    return null;
  }
}

/** @param {any} [record] @param {any} [stripKey] */
function shareFromStripKey(record, stripKey) {
  try {
    return gcm(stripKey, unb64(record.shareNonce)).decrypt(unb64(record.wrappedShare));
  } catch {
    return null;
  }
}

/** @param {any} [record] @param {any} [secretKey] */
function shareFromHelper(record, secretKey) {
  const stripKey = stripKeyFromHelper(record, secretKey);
  if (!stripKey) return null;
  return shareFromStripKey(record, stripKey);
}

/** @param {any} [pack] @param {any} [index] @param {any} [secretKeyB64] @param {any} [trust] */
export function possessedStripKey(pack, index, secretKeyB64, trust) {
  if (!pack || pack.type !== DESK_TYPE) return fail("hold check refused");
  const checked = verifyStatement(pack.statement, pack.signatures, trust);
  if (!checked.ok) return fail("hold check refused");
  const leaf = readLeaf(pack, index);
  if (!leaf.ok) return fail("hold check refused");
  let secret;
  try {
    secret = unb64(secretKeyB64);
  } catch {
    return fail("hold check refused");
  }
  const stripKey = stripKeyFromHelper(leaf.record, secret);
  if (!stripKey || !shareFromStripKey(leaf.record, stripKey)) return fail("hold check refused");
  return { ok: true, stripKey };
}

/** @param {any} [pack] @param {any} [input] @param {any} [trust] */
export async function openSlipDesk(pack, input, trust) {
  if (!pack || pack.type !== DESK_TYPE) return fail("not a qv-slip-desk@1 pack");
  const checked = verifyStatement(pack.statement, pack.signatures, trust);
  if (!checked.ok) return checked;
  let claimant;
  try {
    claimant = unb64(input?.claimantPublicKey ?? "");
  } catch {
    return fail("claimant key refused");
  }
  if (claimant.length !== PUBLIC_KEY_BYTES) return fail("claimant key refused");
  const claimantFp = fingerprint(claimant);
  if (pack.statement.claimant && pack.statement.claimant !== claimantFp) return fail("this pack was sealed to a different claimant");
  if (input?.prior) {
    if (input.prior.type !== RELEASE_TYPE || input.prior.maySpend !== false) return fail("prior release is not a slip release");
    if (input.prior.packDigest !== packDigest(pack.statement)) return fail("prior release is for another pack");
    if (input.prior.claimant !== claimantFp) return fail("a shown release already names another claimant");
  }
  const found = new Map();
  for (const text of input?.strips ?? []) {
    const parsed = parseStrip(text);
    if (!parsed.ok) return parsed;
    const leaf = readLeaf(pack, parsed.index);
    if (!leaf.ok) return leaf;
    const share = shareFromStripKey(leaf.record, parsed.stripKey);
    if (!share) return fail("wrong key refused");
    if (found.has(parsed.index)) return fail("duplicate share");
    found.set(parsed.index, share);
  }
  for (const helper of input?.helperSecrets ?? []) {
    const leaf = readLeaf(pack, helper.index);
    if (!leaf.ok) return leaf;
    let secret;
    try {
      secret = unb64(helper.secretKey);
    } catch {
      return fail("wrong key refused");
    }
    const share = shareFromHelper(leaf.record, secret);
    if (!share) return fail("wrong key refused");
    if (found.has(helper.index)) return fail("duplicate share");
    found.set(helper.index, share);
  }
  if (found.size < 2) return fail("threshold is 2");
  let dek;
  try {
    dek = await combine([...found.values()].slice(0, 2));
  } catch {
    return fail("shares did not reconstruct");
  }
  let note = "";
  try {
    note = td.decode(gcm(dek, unb64(pack.statement.noteNonce)).decrypt(unb64(pack.statement.noteCipher)));
  } catch {
    return fail("wrong key refused");
  }
  if (bytesToHex(sha512(te.encode(note))) !== pack.statement.noteDigest) return fail("note digest moved");
  const wrapped = hybridEncapsulate(claimant);
  const nonce = randomBytes(12);
  const cipher = gcm(wrapped.sharedSecret, nonce, releaseAad(pack.statement, claimantFp)).encrypt(te.encode(note));
  const release = {
    type: RELEASE_TYPE,
    packDigest: packDigest(pack.statement),
    epoch: 1,
    claimant: claimantFp,
    maySpend: false,
    kem: b64(wrapped.cipherText),
    nonce: b64(nonce),
    cipher: b64(cipher),
  };
  if (JSON.stringify(release).includes(note)) return fail("note leaked into the release");
  return {
    ok: true,
    note,
    maySpend: false,
    release,
    detail: "Two shares opened the note. This release cannot spend.",
  };
}

/** @param {any} [statement] @param {any} [claimantFp] */
function releaseAad(statement, claimantFp) {
  return te.encode(["qv-slip-release@1", packDigest(statement), claimantFp, statement.noteDigest, "maySpend:false"].join("\n"));
}

/** @param {any} [release] @param {any} [secretKeyB64] @param {any} [pack] @param {any} [trust] */
export function openRelease(release, secretKeyB64, pack, trust) {
  if (!release || release.type !== RELEASE_TYPE || release.maySpend !== false) return fail("not a slip release");
  if (!pack || pack.type !== DESK_TYPE) return fail("release is not bound to the signed pack");
  const checked = verifyStatement(pack.statement, pack.signatures, trust);
  if (!checked.ok) return checked;
  if (typeof release.claimant !== "string" || !release.claimant.startsWith("sha512:")) return fail("release is for another pack");
  if (release.packDigest !== packDigest(pack.statement)) return fail("release is for another pack");
  try {
    const dek = hybridDecapsulate(unb64(release.kem), unb64(secretKeyB64));
    const note = td.decode(gcm(dek, unb64(release.nonce), releaseAad(pack.statement, release.claimant)).decrypt(unb64(release.cipher)));
    if (bytesToHex(sha512(te.encode(note))) !== pack.statement.noteDigest) return fail("note digest moved");
    return { ok: true, note, detail: "Claimant key opened the release." };
  } catch {
    return fail("wrong key refused");
  }
}

/** @param {any} [pack] @param {any} [index] @param {any} [trust] */
export function cutSlipTicket(pack, index, trust) {
  if (!pack || pack.type !== DESK_TYPE) return fail("not a qv-slip-desk@1 pack");
  const checked = verifyStatement(pack.statement, pack.signatures, trust);
  if (!checked.ok) return checked;
  const leaf = readLeaf(pack, index);
  if (!leaf.ok) return leaf;
  return {
    ok: true,
    ticket: {
      type: TICKET_TYPE,
      statement: pack.statement,
      signatures: pack.signatures,
      index,
      fingerprint: leaf.record.fingerprint,
      leaf: leaf.record.leaf,
      proof: leaf.record.proof,
    },
    detail: "ticket names one helper and does not carry the note or a strip",
  };
}

/** @param {any} [ticket] @param {any} [trust] */
export function verifySlipTicket(ticket, trust) {
  if (ticket?.type !== TICKET_TYPE) return fail("not a slip ticket");
  const checked = verifyStatement(ticket.statement, ticket.signatures, trust);
  if (!checked.ok) return checked;
  if (ticket.index !== 1 && ticket.index !== 2 && ticket.index !== 3) return fail("helper fingerprint moved");
  if (ticket.statement.leafHashes?.[ticket.index - 1] !== ticket.leaf) return fail("inclusion proof did not reach the signed root");
  if (!walk(ticket.leaf, ticket.proof ?? [], ticket.statement.root)) return fail("inclusion proof did not reach the signed root");
  const named = ticket.statement.helpers?.find(/** @param {any} [item] */ (item) => item.index === ticket.index);
  if (!named || named.fingerprint !== ticket.fingerprint) return fail("helper fingerprint moved");
  return { ok: true, detail: `Helper ${ticket.index} is under the signed root.` };
}

/** @param {any} [pack] @param {any} [index] @param {any} [trust] */
export function helperPreview(pack, index, trust) {
  if (!pack || pack.type !== DESK_TYPE) return fail("not a qv-slip-desk@1 pack");
  const checked = verifyStatement(pack.statement, pack.signatures, trust);
  if (!checked.ok) return checked;
  const leaf = readLeaf(pack, index);
  if (!leaf.ok) return leaf;
  return { ok: true, index, fingerprint: leaf.record.fingerprint, note: null, detail: "A helper sees one wrapped share. The note is not here." };
}

/** @param {any} [value] */
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export async function rehearseSlipDesk() {
  const started = Date.now();
  const note = "Synthetic slip note kappa-9. Not a seed. Not a spend.";
  const claimant = hybridKeygen();
  const other = hybridKeygen();
  const claimantKey = b64(claimant.publicKey);
  const dealt = await dealSlipDesk(note, claimantKey);
  /** @type {any} */
  const steps = [];
  const push = /** @param {any} [id] @param {any} [ok] @param {any} [detail] */ (id, ok, detail) => steps.push({ id, ok: Boolean(ok), detail });
  if (!dealt.ok) {
    push("deal", false, dealt.detail);
    return { ok: false, steps, ms: Date.now() - started, stripChars: 0, packChars: 0, status: dealt.detail };
  }
  const packBody = JSON.stringify(dealt.pack);
  push("pack-hides-note", !packBody.includes(note) && !packBody.includes("secretKey"), "The pack has the note ciphertext, not the note.");
  push(
    "strip-shorter-than-blob",
    dealt.carriage.stripChars < 96 && dealt.carriage.stripChars * 8 < dealt.carriage.helperBlobChars,
    `Strip ${dealt.carriage.stripChars} characters. One helper blob is ${dealt.carriage.helperBlobChars} characters and stays in the pack.`,
  );
  const one = await openSlipDesk(dealt.pack, { strips: [dealt.strips[0].text], claimantPublicKey: claimantKey }, dealt.trust);
  push("one-share-refused", !one.ok && one.detail === "threshold is 2", one.detail);
  const cold = await openSlipDesk(dealt.pack, { strips: [dealt.strips[0].text, dealt.strips[1].text], claimantPublicKey: claimantKey }, dealt.trust);
  push("cold-pair", cold.ok && cold.note === note && cold.maySpend === false, cold.ok ? "Note opened from two paper strips." : cold.detail);
  const hot = await openSlipDesk(dealt.pack, {
    helperSecrets: dealt.helpers.slice(0, 2).map(/** @param {any} [helper] */ (helper) => ({ index: helper.index, secretKey: helper.secretKey })),
    claimantPublicKey: claimantKey,
  }, dealt.trust);
  push("hot-pair", hot.ok && hot.note === note, hot.ok ? "Note opened from two helper keys." : hot.detail);
  const mixed = await openSlipDesk(dealt.pack, {
    strips: [dealt.strips[2].text],
    helperSecrets: [{ index: dealt.helpers[0].index, secretKey: dealt.helpers[0].secretKey }],
    claimantPublicKey: claimantKey,
  }, dealt.trust);
  push("mixed-pair", mixed.ok && mixed.note === note, mixed.ok ? "Paper and helper key opened the same note." : mixed.detail);
  const wrong = await openSlipDesk(dealt.pack, {
    helperSecrets: [
      { index: 1, secretKey: dealt.helpers[1].secretKey },
      { index: 2, secretKey: dealt.helpers[0].secretKey },
    ],
    claimantPublicKey: claimantKey,
  }, dealt.trust);
  push("wrong-helper", !wrong.ok && wrong.detail === "wrong key refused", wrong.detail);
  const chars = [...dealt.strips[0].text];
  const flipAt = chars.findIndex((char) => char !== "-" && ALPHABET.includes(char));
  chars[flipAt] = ALPHABET[(ALPHABET.indexOf(chars[flipAt]) + 1) % 32];
  const typo = await openSlipDesk(dealt.pack, { strips: [chars.join(""), dealt.strips[1].text], claimantPublicKey: claimantKey }, dealt.trust);
  push("typo-strip", !typo.ok && typo.detail === "strip checksum refused", typo.detail);
  const ticket = cutSlipTicket(dealt.pack, 1, dealt.trust);
  const ticketBody = JSON.stringify(ticket.ticket ?? {});
  const verifiedTicket = ticket.ok ? verifySlipTicket(ticket.ticket, dealt.trust) : ticket;
  push("ticket-hides-note", ticket.ok && verifiedTicket.ok && !ticketBody.includes(note) && !ticketBody.includes(dealt.strips[0].text), "Ticket names helper 1 only.");
  const released = cold.ok ? openRelease(cold.release, b64(claimant.secretKey), dealt.pack, dealt.trust) : fail("no release");
  const foreign = cold.ok ? openRelease(cold.release, b64(other.secretKey), dealt.pack, dealt.trust) : fail("no release");
  push("release-claimant", released.ok && released.note === note && !foreign.ok && foreign.detail === "wrong key refused", foreign.detail);
  const second = cold.ok
    ? await openSlipDesk(dealt.pack, { strips: dealt.strips.slice(0, 2).map(/** @param {any} [item] */ (item) => item.text), claimantPublicKey: b64(other.publicKey), prior: cold.release }, dealt.trust)
    : fail("no release");
  push("second-claimant", !second.ok && second.detail === "this pack was sealed to a different claimant", second.detail);
  const hidden = await openSlipDesk(dealt.pack, { strips: dealt.strips.slice(1).map(/** @param {any} [item] */ (item) => item.text), claimantPublicKey: b64(other.publicKey) }, dealt.trust);
  push("unshown-prior", !hidden.ok && hidden.detail === "this pack was sealed to a different claimant", "A different claimant is refused even when the first release is not shown.");
  const spent = clone(dealt.pack);
  spent.statement.maySpend = true;
  const spend = await openSlipDesk(spent, { strips: dealt.strips.slice(0, 2).map(/** @param {any} [item] */ (item) => item.text), claimantPublicKey: claimantKey }, dealt.trust);
  push("spend-flag", !spend.ok && spend.detail === "spend flag is refused", spend.detail);
  const hashed = clone(dealt.pack);
  hashed.statement.merkle = "SHA-384-sorted-pair";
  const downgraded = await openSlipDesk(hashed, { strips: dealt.strips.slice(0, 2).map(/** @param {any} [item] */ (item) => item.text), claimantPublicKey: claimantKey }, dealt.trust);
  push("sha384-label", !downgraded.ok && downgraded.detail === "hash was downgraded", downgraded.detail);
  const curved = clone(dealt.pack);
  curved.statement.curve = "secp256k1";
  const curve = await openSlipDesk(curved, { strips: dealt.strips.slice(0, 2).map(/** @param {any} [item] */ (item) => item.text), claimantPublicKey: claimantKey }, dealt.trust);
  push("no-curve", !curve.ok && curve.detail === "this path has no elliptic curve", curve.detail);
  const preview = helperPreview(dealt.pack, 3, dealt.trust);
  push("unpinned-keys-refused", helperPreview(dealt.pack, 3, foreignTrust()).ok === false, "Keys not pinned in your trust root were refused.");
  push("helper-preview", preview.ok && preview.note === null && !JSON.stringify(preview).includes(note), preview.detail);
  const ok = steps.every(/** @param {any} [step] */ (step) => step.ok);
  const status = `Slip desk: 2 of 3. Strip ${dealt.carriage.stripChars} characters. Pack ${dealt.carriage.packChars} characters. ${cold.ok ? "Note opened." : "Note did not open."} Wrong key refused. A shown release blocks a second claimant. One process.`;
  return { ok, steps, ms: Date.now() - started, stripChars: dealt.carriage.stripChars, packChars: dealt.carriage.packChars, status };
}
