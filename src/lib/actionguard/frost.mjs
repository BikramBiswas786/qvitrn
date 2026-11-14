/**
 * RFC 9591 FROST over secp256k1, trusted dealer.
 * Classical Schnorr. Not post-quantum. Not distributed key generation.
 * A quantum break of secp256k1 breaks this quorum. It does not break ML-KEM.
 */
import { secp256k1_FROST } from "@noble/curves/secp256k1.js";

export const FROST_DEAL = "TRUSTED_DEALER_NOT_DKG";
export const FROST_NAME = "FROST-secp256k1-SHA256-v1";

function b64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function unb64(text) {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

export function dealQuorum() {
  return secp256k1_FROST.trustedDealer({ min: 2, max: 3 });
}

function signIds(deal, message, ids) {
  const commits = ids.map((id) => ({ id, committed: secp256k1_FROST.commit(deal.secretShares[id]) }));
  const commitmentList = commits.map((item) => item.committed.commitments);
  const sigShares = {};
  for (const item of commits) {
    sigShares[item.id] = secp256k1_FROST.signShare(
      deal.secretShares[item.id],
      deal.public,
      item.committed.nonces,
      commitmentList,
      message,
    );
  }
  const signature = secp256k1_FROST.aggregate(deal.public, commitmentList, message, sigShares);
  return {
    algorithm: FROST_NAME,
    rfc: "RFC 9591",
    deal: FROST_DEAL,
    signers: ids.length,
    groupPublicKey: b64(deal.public.commitments[0]),
    signature: b64(signature),
    classical: true,
    postQuantum: false,
    note: "secp256k1 Schnorr from a trusted dealer in this process. Not distributed key generation. Not a post-quantum signature.",
  };
}

export function signQuorum(deal, message) {
  const bytes = typeof message === "string" ? new TextEncoder().encode(message) : message;
  const ids = Object.keys(deal.secretShares).slice(0, 2);
  const proof = signIds(deal, bytes, ids);
  return { ...proof, message: typeof message === "string" ? message : "" };
}

export function quorumWithCount(deal, message, count) {
  try {
    const bytes = new TextEncoder().encode(message);
    const ids = Object.keys(deal.secretShares).slice(0, count);
    const proof = signIds(deal, bytes, ids);
    return { ok: true, proof: { ...proof, message } };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : "quorum failed" };
  }
}

export function verifyQuorum(proof, message) {
  if (!proof || proof.deal !== FROST_DEAL || proof.algorithm !== FROST_NAME || proof.postQuantum !== false) return false;
  if (typeof message === "string" && proof.message !== message) return false;
  try {
    const bytes = typeof message === "string" ? new TextEncoder().encode(message) : message;
    return secp256k1_FROST.verify(unb64(proof.signature), bytes, unb64(proof.groupPublicKey)) === true;
  } catch {
    return false;
  }
}
