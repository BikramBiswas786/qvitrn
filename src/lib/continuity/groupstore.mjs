/**
 * qv-group-store@1
 * Keeps a qv-vault@4 note's recovery groups across a reload: the vault file, the member keys, and the trust root
 * are sealed together under a passphrase (scrypt N=2^15, r=8, p=1 -> AES-256-GCM). The stored record is ciphertext
 * plus public KDF parameters and a digest of the vault file; no member secret, no note text, and no passphrase.
 * The holder key is never stored here. The trust root is inside the ciphertext, so editing the record cannot swap it.
 * In the browser the record lives in IndexedDB on this device only. Not a backup service. Not an audit.
 */
import { gcm } from "@noble/ciphers/aes.js";
import { scrypt } from "@noble/hashes/scrypt.js";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { canonical } from "./envelope.mjs";

export const GROUP_STORE_TYPE = "qv-group-store@1";
const N = 2 ** 15;
const te = new TextEncoder();
const td = new TextDecoder();

/** @param {string} detail @returns {any} */
function fail(detail) {
  return { ok: false, detail };
}

/** @param {Uint8Array} bytes */
function b64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

/** @param {string} text */
function unb64(text) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

/** @param {unknown} passphrase @param {any} kdf */
function keyOf(passphrase, kdf) {
  if (typeof passphrase !== "string" || passphrase.length < 10 || passphrase.length > 200) return null;
  if (kdf?.name !== "scrypt" || kdf.N !== N || kdf.r !== 8 || kdf.p !== 1 || typeof kdf.salt !== "string") return null;
  return scrypt(te.encode(passphrase), unb64(kdf.salt), { N: kdf.N, r: kdf.r, p: kdf.p, dkLen: 32 });
}

/** @param {any} record */
function aadOf(record) {
  return te.encode(`${GROUP_STORE_TYPE}|${canonical(record.kdf)}|${record.vaultDigest}|${record.savedAt}`);
}

/**
 * @param {{ vault: any, members: any[], trust: any }} groups
 * @param {string} passphrase
 */
export function sealGroups(groups, passphrase) {
  if (!groups?.vault || !Array.isArray(groups.members) || groups.members.length < 1 || !groups.trust) return fail("recovery groups missing");
  const kdf = { name: "scrypt", N, r: 8, p: 1, salt: b64(randomBytes(16)) };
  const key = keyOf(passphrase, kdf);
  if (!key) return fail("passphrase must be 10 to 200 characters");
  const nonce = randomBytes(12);
  const record = { type: GROUP_STORE_TYPE, kdf, vaultDigest: `sha384:${bytesToHex(sha384(te.encode(canonical(groups.vault))))}`, savedAt: new Date().toISOString(), nonce: b64(nonce), cipher: "" };
  const plain = te.encode(JSON.stringify({ vault: groups.vault, members: groups.members, trust: groups.trust }));
  record.cipher = b64(gcm(key, nonce, aadOf(record)).encrypt(plain));
  key.fill(0);
  plain.fill(0);
  return { ok: true, record, detail: "Recovery groups sealed under your passphrase. The record holds no member secret and no note text." };
}

/** @param {any} record @param {string} passphrase */
export function openGroups(record, passphrase) {
  if (record?.type !== GROUP_STORE_TYPE || typeof record.cipher !== "string" || typeof record.nonce !== "string") return fail("group store refused");
  const key = keyOf(passphrase, record.kdf);
  if (!key) return fail("passphrase refused");
  let groups;
  try {
    groups = JSON.parse(td.decode(gcm(key, unb64(record.nonce), aadOf(record)).decrypt(unb64(record.cipher))));
  } catch {
    return fail("passphrase refused or record edited");
  } finally {
    key.fill(0);
  }
  if (`sha384:${bytesToHex(sha384(te.encode(canonical(groups.vault))))}` !== record.vaultDigest) return fail("group store refused");
  return { ok: true, groups, detail: "Recovery groups unlocked on this device." };
}
