/**
 * qv-smtp@1
 * A local SMTP dialogue: EHLO, MAIL FROM, RCPT TO, DATA, QUIT.
 * The receiver must load a qv-alias-directory@1 file. A loose card list is refused.
 * Runs on this device only; no public mail server or name server.
 * qv-smtp@2: a 550 ends the session; MAIL FROM must name a listed, signed sender card that signed the letter;
 * a delivered letter comes with a receipt signed by the local mail host, and a letter without one does not open.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";
import { canonical } from "./envelope.mjs";
import { b64, createSigner, pinKeys, pinnedDual, unb64 } from "../trust/trust.mjs";
import { verifyCard, verifyLetter } from "./aliascard.mjs";

export const DIRECTORY_PURPOSE = "alias-directory";
export const DELIVERY_PURPOSE = "mail-delivery";
const te = new TextEncoder();

/** @param {any} [cards] */
function directoryBytes(cards) {
  return te.encode(`qv-alias-directory@2|${bytesToHex(sha384(te.encode(canonical({ type: "qv-alias-directory@1", cards }))))}`);
}

/** The directory host signs the card list with keys pinned in the reader's trust root. * @param {any} [cards]
 */
export function signDirectory(cards, signer = createSigner(DIRECTORY_PURPOSE)) {
  const bytes = directoryBytes(cards);
  return {
    directory: {
      type: "qv-alias-directory@1",
      cards,
      signatures: {
        mlDsa87: { algorithm: "ML-DSA-87", publicKey: b64(signer.dsa.publicKey), value: b64(ml_dsa87.sign(bytes, signer.dsa.secretKey)) },
        slhDsa: { algorithm: "SLH-DSA-SHA2-256f", publicKey: b64(signer.slh.publicKey), value: b64(slh_dsa_sha2_256f.sign(bytes, signer.slh.secretKey)) },
      },
    },
    trust: signer.trust,
  };
}

/** @param {any} [directory] @param {any} [trust] */
export function verifyDirectory(directory, trust) {
  if (directory?.type !== "qv-alias-directory@1" || !Array.isArray(directory.cards)) return fail("directory file required");
  const sig = directory.signatures;
  if (!sig?.mlDsa87 || !sig?.slhDsa) return fail("directory is not signed");
  if (!pinnedDual(trust, DIRECTORY_PURPOSE, sig)) return fail("directory keys are not pinned in your trust root");
  try {
    const bytes = directoryBytes(directory.cards);
    if (!ml_dsa87.verify(unb64(sig.mlDsa87.value), bytes, unb64(sig.mlDsa87.publicKey))) return fail("directory signature refused");
    if (!slh_dsa_sha2_256f.verify(unb64(sig.slhDsa.value), bytes, unb64(sig.slhDsa.publicKey))) return fail("directory signature refused");
  } catch {
    return fail("directory signature refused");
  }
  return { ok: true };
}

/**
 * A refusal. Typed loosely so callers can read fields of the success shape after checking ok.
 * @param {string} detail
 * @returns {any}
 */
function fail(detail) {
  return { ok: false, detail };
}

/** A local mail host: directory keys and delivery-receipt keys, both pinned in one trust root. */
export function createMailHost() {
  const signer = createSigner(DIRECTORY_PURPOSE);
  const delivery = { dsa: ml_dsa87.keygen(), slh: slh_dsa_sha2_256f.keygen() };
  const root = pinKeys(signer.trust.root, signer.ownerSecret, [
    { purpose: `${DELIVERY_PURPOSE}/ML-DSA-87`, algorithm: "ML-DSA-87", publicKey: delivery.dsa.publicKey },
    { purpose: `${DELIVERY_PURPOSE}/SLH-DSA-SHA2-256f`, algorithm: "SLH-DSA-SHA2-256f", publicKey: delivery.slh.publicKey },
  ]);
  return { ...signer, delivery, trust: { root, ownerFingerprint: signer.trust.ownerFingerprint } };
}

/** @param {any} [letter] */
function letterDigest(letter) {
  return bytesToHex(sha384(te.encode(canonical(letter))));
}

/** @param {any} [body] */
function receiptBytes(body) {
  return te.encode(`qv-delivery@1|${canonical(body)}`);
}

/** @param {any} [host] @param {any} [letter] */
function signReceipt(host, letter) {
  const body = { type: "qv-delivery@1", letterId: letter.id, from: letter.from, to: letter.to, letterDigest: letterDigest(letter) };
  const bytes = receiptBytes(body);
  return {
    ...body,
    signatures: {
      mlDsa87: { algorithm: "ML-DSA-87", publicKey: b64(host.delivery.dsa.publicKey), value: b64(ml_dsa87.sign(bytes, host.delivery.dsa.secretKey)) },
      slhDsa: { algorithm: "SLH-DSA-SHA2-256f", publicKey: b64(host.delivery.slh.publicKey), value: b64(slh_dsa_sha2_256f.sign(bytes, host.delivery.slh.secretKey)) },
    },
  };
}

/** A receipt must name this exact letter and be signed by delivery keys pinned in `trust`. * @param {any} [receipt]
 * @param {any} [letter]
 * @param {any} [trust]
 */
export function verifyDeliveryReceipt(receipt, letter, trust) {
  if (!receipt) return fail("delivery receipt required");
  if (receipt.type !== "qv-delivery@1" || !receipt.signatures) return fail("delivery receipt refused");
  if (!pinnedDual(trust, DELIVERY_PURPOSE, receipt.signatures)) return fail("delivery keys are not pinned in your trust root");
  const body = { type: receipt.type, letterId: receipt.letterId, from: receipt.from, to: receipt.to, letterDigest: receipt.letterDigest };
  if (body.letterId !== letter?.id || body.from !== letter?.from || body.to !== letter?.to || body.letterDigest !== letterDigest(letter)) return fail("delivery receipt does not match this letter");
  try {
    const bytes = receiptBytes(body);
    if (!ml_dsa87.verify(unb64(receipt.signatures.mlDsa87.value), bytes, unb64(receipt.signatures.mlDsa87.publicKey))) return fail("delivery receipt refused");
    if (!slh_dsa_sha2_256f.verify(unb64(receipt.signatures.slhDsa.value), bytes, unb64(receipt.signatures.slhDsa.publicKey))) return fail("delivery receipt refused");
  } catch {
    return fail("delivery receipt refused");
  }
  return { ok: true };
}

/** @param {any} [path] */
function aliasOf(path) {
  const inner = path.trim().replace(/^</, "").replace(/>$/, "");
  const at = inner.lastIndexOf("@");
  return at > 0 ? inner.slice(0, at) : "";
}

/** @param {any} [cards] @param {any} [id] */
function listedCard(cards, id) {
  const card = cards.find(/** @param {any} [item] */ (item) => item?.id === id);
  return card && card.state !== "retired" && verifyCard(card).ok ? card : null;
}

/**
 * Run one SMTP dialogue against a signed directory. Replies are returned; a 5xx reply ends the session,
 * so nothing after a 550 is read. `host` (from createMailHost) signs a delivery receipt for the letter.
 * @param {any} [lines]
 * @param {any} [directory]
 * @param {any} [trust]
 * @param {any} [host]
 */
export function deliverSmtp(lines, directory, trust, host) {
  if (!Array.isArray(lines) || directory?.type !== "qv-alias-directory@1" || !Array.isArray(directory.cards)) return fail("directory file required");
  const signedDirectory = verifyDirectory(directory, trust);
  if (!signedDirectory.ok) return signedDirectory;
  const cards = directory.cards;
  const replies = ["220 qvitrn.local ESMTP"];
  const end = /** @param {any} [code] @param {any} [detail] */ (code, detail) => {
    replies.push(`${code} ${detail}`, "221 closing after refusal");
    return { ok: false, detail, replies, ended: true };
  };
  let state = "need-ehlo";
  let fromCard = null;
  let toCard = null;
  const data = [];
  for (const line of lines) {
    if (typeof line !== "string") return end(500, "smtp refused");
    if (state === "data") {
      if (line === ".") {
        state = "need-quit";
        replies.push("250 queued");
        continue;
      }
      data.push(line);
      continue;
    }
    const upper = line.toUpperCase();
    if (state === "need-ehlo" && upper.startsWith("EHLO ")) {
      state = "need-mail";
      replies.push("250 qvitrn.local");
      continue;
    }
    if (state === "need-mail" && upper.startsWith("MAIL FROM:")) {
      fromCard = listedCard(cards, aliasOf(line.slice(10)));
      if (!fromCard) return end(550, "sender is not a listed alias card");
      state = "need-rcpt";
      replies.push("250 ok");
      continue;
    }
    if (state === "need-rcpt" && upper.startsWith("RCPT TO:")) {
      toCard = listedCard(cards, aliasOf(line.slice(8)));
      if (!toCard) return end(550, "alias refused");
      state = "need-data";
      replies.push("250 ok");
      continue;
    }
    if (state === "need-data" && upper === "DATA") {
      state = "data";
      replies.push("354 end with .");
      continue;
    }
    if (state === "need-quit" && upper === "QUIT") {
      state = "done";
      replies.push("221 bye");
      continue;
    }
    return end(503, "smtp refused");
  }
  if (state !== "done") return { ok: false, detail: "smtp refused", replies };
  let letter;
  try {
    letter = JSON.parse(data.join(""));
  } catch {
    return { ok: false, detail: "letter refused", replies };
  }
  if (letter?.to !== toCard.id) return { ok: false, detail: "letter refused", replies };
  if (letter?.from !== fromCard.id) return { ok: false, detail: "MAIL FROM does not match the letter sender", replies };
  const signed = verifyLetter(letter, fromCard);
  if (!signed.ok) return { ok: false, detail: signed.detail, replies };
  if (!host?.delivery) return { ok: false, detail: "no mail host to sign a delivery receipt", replies };
  return { ok: true, letter, receipt: signReceipt(host, letter), replies, detail: "Mail handshake delivered the sealed letter on this device, with a signed delivery receipt." };
}
