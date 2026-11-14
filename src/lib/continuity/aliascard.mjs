/**
 * qv-alias-card@2 helpers.
 * The alias id is a hash over all four public keys, so a card that swaps any key gets a different id.
 * Every card, including a retire card, is signed with the alias's own ML-DSA-87 key.
 */
import { sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { canonical } from "./envelope.mjs";
import { b64, unb64 } from "../trust/trust.mjs";

const te = new TextEncoder();

/** @param {any} [keys] */
export function aliasIdOf(keys) {
  const bound = canonical({ type: "qv-alias-id@2", boxPk: keys.boxPk, inboxPk: keys.inboxPk, devicePk: keys.devicePk, signPk: keys.signPk });
  return `sha512:${bytesToHex(sha512(te.encode(bound)))}`;
}

/** @param {any} [card] */
export function cardBody(card) {
  return { type: "qv-alias-card@1", label: card.label, id: card.id, boxPk: card.boxPk, inboxPk: card.inboxPk, devicePk: card.devicePk, signPk: card.signPk, state: card.state === "retired" ? "retired" : "active" };
}

/** @param {any} [alias] @param {any} [state] */
export function signCard(alias, state) {
  const body = cardBody({ ...alias, state });
  return { ...body, sig: b64(ml_dsa87.sign(te.encode(canonical(body)), unb64(alias.signSk))) };
}

/** @param {any} [card] */
export function verifyCard(card) {
  if (card?.type !== "qv-alias-card@1" || typeof card.id !== "string" || typeof card.sig !== "string") return { ok: false, detail: "alias card is not signed" };
  for (const key of ["boxPk", "inboxPk", "devicePk", "signPk"]) if (typeof card[key] !== "string") return { ok: false, detail: "alias refused" };
  if (card.state !== "active" && card.state !== "retired") return { ok: false, detail: "alias refused" };
  if (aliasIdOf(card) !== card.id) return { ok: false, detail: "alias id does not match its keys" };
  let signed = false;
  try {
    signed = ml_dsa87.verify(unb64(card.sig), te.encode(canonical(cardBody(card))), unb64(card.signPk));
  } catch {
    signed = false;
  }
  if (!signed) return { ok: false, detail: "alias card signature refused" };
  return { ok: true };
}

/** Check a sealed letter's ML-DSA-87 signature, and that the sender card names the same alias and key. * @param {any} [letter]
 * @param {any} [senderCard]
 */
export function verifyLetter(letter, senderCard, requireCard = true) {
  if (letter?.type !== "qv-letter@2" || typeof letter.sig !== "string" || typeof letter.signPk !== "string") return { ok: false, detail: "letter refused" };
  if (requireCard || senderCard) {
    if (!senderCard) return { ok: false, detail: "sender card required" };
    if (!verifyCard(senderCard).ok || senderCard.state === "retired" || senderCard.id !== letter.from || senderCard.signPk !== letter.signPk) return { ok: false, detail: "sender card refused" };
  }
  const body = {
    type: letter.type,
    id: letter.id,
    from: letter.from,
    to: letter.to,
    subjectHash: letter.subjectHash,
    kem: letter.kem,
    inboxKem: letter.inboxKem,
    deviceKem: letter.deviceKem,
    nonce: letter.nonce,
    cipher: letter.cipher,
    signPk: letter.signPk,
  };
  let signed = false;
  try {
    signed = ml_dsa87.verify(unb64(letter.sig), te.encode(canonical(body)), unb64(letter.signPk));
  } catch {
    signed = false;
  }
  if (!signed) return { ok: false, detail: "letter refused" };
  return { ok: true, body };
}
