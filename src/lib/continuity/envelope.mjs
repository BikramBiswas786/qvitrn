/**
 * qv-key-continuity@1
 * Opt-in sidecar for newly created synthetic files only.
 * Does not read or write vault@2, hybridAesKey, or any ledger.
 * Dual signatures are SIMULATED_DUAL_SIGNATURE: two algorithms, one process.
 * SLH-DSA-SHA2-128f is category 1. It is not a strength match for ML-DSA-65.
 */
import { aeskw, aeskwp, gcm } from "@noble/ciphers/aes.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { slh_dsa_sha2_128f } from "@noble/post-quantum/slh-dsa.js";
import { combine, split } from "shamir-secret-sharing";
import { createTrustRoot, isPinned, shortOwner } from "../trust/trust.mjs";

/**
 * A refusal. Typed loosely so callers can read the success shape after checking ok.
 * @param {string} detail
 * @returns {any}
 */
function refuse(detail) {
  return { ok: false, detail };
}

export const ENVELOPE_TYPE = "qv-key-continuity@1";
export const SLH_ID = "SLH-DSA-SHA2-128f";
export const DSA_ID = "ML-DSA-65";
export const ENVELOPE_PURPOSE = "recovery-envelope";
const SELF_CONSISTENT = "self-consistent only: the signing keys came with this file and no pinned record was checked";

/** Pin the envelope signing keys in a trust root the envelope does not carry. * @param {any} [signing]
 */
function pinEnvelopeSigner(signing) {
  return createTrustRoot("recovery envelope signer", [
    { purpose: `${ENVELOPE_PURPOSE}/${DSA_ID}`, algorithm: DSA_ID, publicKey: signing.dsaPk },
    { purpose: `${ENVELOPE_PURPOSE}/${SLH_ID}`, algorithm: SLH_ID, publicKey: signing.slhPk },
  ]).trust;
}

/**
 * 0 = not pinned; "direct" = the signing keys are pinned in the trust root; a number = reached through that many handovers.
 * @param {any} [signatures] @param {any} [registry] @param {any} [trust] @param {any} [body]
 * @returns {0 | "direct" | number}
 */
function signerPinned(signatures, registry, trust, body) {
  const dsaKey = registry.find(/** @param {any} [item] */ (item) => item.keyId === signatures?.mlDsa65?.keyId);
  const slhKey = registry.find(/** @param {any} [item] */ (item) => item.keyId === signatures?.slhDsa?.keyId);
  if (!dsaKey || !slhKey) return 0;
  if (isPinned(trust, `${ENVELOPE_PURPOSE}/${DSA_ID}`, unb64(dsaKey.publicKey)) && isPinned(trust, `${ENVELOPE_PURPOSE}/${SLH_ID}`, unb64(slhKey.publicKey))) return "direct";
  return chainPinned(body?.lineage, body?.vaultId, unb64(dsaKey.publicKey), unb64(slhKey.publicKey), trust);
}
const ALLOWED_SIGNATURES = [DSA_ID, SLH_ID];

const te = new TextEncoder();

/** @param {any} [n] */
function random(n) {
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out;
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

/** @param {any} [value] */
function utf8(value) {
  return te.encode(value);
}

/** @param {any} [bytes] */
function hex(bytes) {
  return bytesToHex(bytes);
}

/** @param {any} [value] */
function digestBytes(value) {
  const bytes = typeof value === "string" ? utf8(value) : value;
  return `sha384:${hex(sha384(bytes))}`;
}

export const HANDOVER_TYPE = "qv-handover@1";

/** What a signer signs to name the next epoch's signer. @param {string} vaultId @param {number} epoch @param {Uint8Array} dsaPk @param {Uint8Array} slhPk */
function handoverBytes(vaultId, epoch, dsaPk, slhPk) {
  return utf8(`${HANDOVER_TYPE}|${vaultId}|${epoch}|${digestBytes(dsaPk)}|${digestBytes(slhPk)}`);
}

/** Key that seals the successor's secret keys: only someone holding the file key (owner, or a recovered claimant) can open it. @param {Uint8Array} dek @param {string} vaultId @param {number} epoch */
function successorKey(dek, vaultId, epoch) {
  return hkdf(sha384, dek, utf8(HANDOVER_TYPE), utf8(`successor|${vaultId}|${epoch}`), 32);
}

/**
 * Make the next epoch's signing keys now. The current (pinned) signer signs a handover naming them; their
 * secret keys are sealed under the file key. A settlement opens them and signs with keys the owner's
 * trust root reaches through the handover chain.
 * @param {Uint8Array} dek @param {string} vaultId @param {number} epoch @param {any} signing
 */
function makeSuccessor(dek, vaultId, epoch, signing) {
  const dsa = ml_dsa65.keygen();
  const slh = slh_dsa_sha2_128f.keygen();
  const secret = new Uint8Array(dsa.secretKey.length + slh.secretKey.length);
  secret.set(dsa.secretKey, 0);
  secret.set(slh.secretKey, dsa.secretKey.length);
  const nonce = random(12);
  const sealed = gcm(successorKey(dek, vaultId, epoch), nonce, utf8(HANDOVER_TYPE)).encrypt(secret);
  secret.fill(0);
  const message = handoverBytes(vaultId, epoch, dsa.publicKey, slh.publicKey);
  return {
    type: HANDOVER_TYPE,
    epoch,
    signer: { dsaPk: b64(signing.dsaPk), slhPk: b64(signing.slhPk) },
    next: { dsaPk: b64(dsa.publicKey), slhPk: b64(slh.publicKey) },
    signatures: { mlDsa65: b64(ml_dsa65.sign(message, signing.dsaSk)), slhDsa: b64(slh_dsa_sha2_128f.sign(message, signing.slhSk)) },
    sealed: { nonce: b64(nonce), cipher: b64(sealed) },
  };
}

/** Open the successor's secret keys with the file key. @param {any} envelope @param {Uint8Array} dek */
function openSuccessor(envelope, dek) {
  const s = envelope?.successor;
  if (!s || s.type !== HANDOVER_TYPE) return null;
  try {
    const secret = gcm(successorKey(dek, envelope.vaultId, s.epoch), unb64(s.sealed.nonce), utf8(HANDOVER_TYPE)).decrypt(unb64(s.sealed.cipher));
    const dsaSk = secret.slice(0, 4032);
    const slhSk = secret.slice(4032);
    const epoch = envelope.epoch + 1;
    return { dsaId: `dsa-e${epoch}`, dsaPk: unb64(s.next.dsaPk), dsaSk, slhId: `slh-e${epoch}`, slhPk: unb64(s.next.slhPk), slhSk };
  } catch {
    return null;
  }
}

/** The public part of a handover, as carried in a later envelope's lineage. @param {any} s */
function handoverPublic(s) {
  return { type: HANDOVER_TYPE, epoch: s.epoch, signer: s.signer, next: s.next, signatures: s.signatures };
}

/**
 * Walk the handover chain: the first signer must be pinned in the trust root, each handover must be signed by
 * its signer over the next keys, and the last named keys must be the keys that signed this envelope.
 * @param {any} lineage @param {string} vaultId @param {Uint8Array} dsaPk @param {Uint8Array} slhPk @param {any} trust
 */
function chainPinned(lineage, vaultId, dsaPk, slhPk, trust) {
  if (!Array.isArray(lineage) || !lineage.length) return 0;
  const first = lineage[0];
  try {
    if (!isPinned(trust, `${ENVELOPE_PURPOSE}/${DSA_ID}`, unb64(first.signer.dsaPk)) || !isPinned(trust, `${ENVELOPE_PURPOSE}/${SLH_ID}`, unb64(first.signer.slhPk))) return 0;
    for (let i = 0; i < lineage.length; i += 1) {
      const h = lineage[i];
      if (h?.type !== HANDOVER_TYPE) return 0;
      if (i > 0 && (h.signer.dsaPk !== lineage[i - 1].next.dsaPk || h.signer.slhPk !== lineage[i - 1].next.slhPk || h.epoch <= lineage[i - 1].epoch)) return 0;
      const message = handoverBytes(vaultId, h.epoch, unb64(h.next.dsaPk), unb64(h.next.slhPk));
      if (!ml_dsa65.verify(unb64(h.signatures.mlDsa65), message, unb64(h.signer.dsaPk))) return 0;
      if (!slh_dsa_sha2_128f.verify(unb64(h.signatures.slhDsa), message, unb64(h.signer.slhPk))) return 0;
    }
    const last = lineage[lineage.length - 1];
    if (last.next.dsaPk !== b64(dsaPk) || last.next.slhPk !== b64(slhPk)) return 0;
  } catch {
    return 0;
  }
  return lineage.length;
}

/**
 * @param {any} [value]
 * @returns {string}
 */
export function canonical(value) {
  if (value === null) return "null";
  if (typeof value === "string") {
    for (const char of value) {
      const code = char.codePointAt(0) ?? 0;
      if (code >= 0xd800 && code <= 0xdfff) throw new Error("invalid unicode");
    }
    return JSON.stringify(value);
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isInteger(value)) throw new Error("ambiguous number");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item)).join(",")}]`;
  if (typeof value === "object") {
    const keys = Object.keys(value);
    if (new Set(keys).size !== keys.length) throw new Error("duplicate key");
    keys.sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  throw new Error("unsupported value");
}

/** @param {any} [text] */
export function assertNoDuplicateKeys(text) {
  let i = 0;
  const stack = [];
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') {
      const start = i;
      i += 1;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === "\\") i += 2;
        else i += 1;
      }
      const token = text.slice(start, i + 1);
      i += 1;
      while (text[i] === " " || text[i] === "\n") i += 1;
      if (text[i] === ":" && stack.at(-1) instanceof Set) {
        const keys = /** @type {Set<string>} */ (stack.at(-1));
        if (keys.has(token)) throw new Error("duplicate key");
        keys.add(token);
      }
      continue;
    }
    if (ch === "{") stack.push(new Set());
    else if (ch === "[") stack.push(null);
    else if (ch === "}" || ch === "]") stack.pop();
    i += 1;
  }
  return true;
}

/** @param {any} [publicKey] */
function fingerprint(publicKey) {
  return `sha384:${hex(sha384(publicKey)).slice(0, 32)}`;
}

/** @param {any} [publicKey] */
function claimantFingerprint(publicKey) {
  return digestBytes(publicKey);
}

export const CLAIMANT_AUTH_TYPE = "qv-claimant-auth@1";

/** @param {any} [value] */
function asPublicKey(value) {
  if (value instanceof Uint8Array) return value;
  if (typeof value === "string") return unb64(value);
  throw new Error("claimant public key missing");
}

/** @param {any} [signing] */
function materializeSigning(signing) {
  if (signing?.dsaSk && signing?.slhSk) return signing;
  if (!signing?.dsaSkB64 || !signing?.slhSkB64) throw new Error("owner signing key missing");
  return {
    dsaId: signing.dsaId,
    dsaPk: unb64(signing.dsaPkB64),
    dsaSk: unb64(signing.dsaSkB64),
    slhId: signing.slhId,
    slhPk: unb64(signing.slhPkB64),
    slhSk: unb64(signing.slhSkB64),
  };
}

/** @param {any} [signing] */
function exportOwnerSigning(signing) {
  return {
    type: "qv-owner-signing@1",
    dsaId: signing.dsaId,
    dsaPkB64: b64(signing.dsaPk),
    dsaSkB64: b64(signing.dsaSk),
    slhId: signing.slhId,
    slhPkB64: b64(signing.slhPk),
    slhSkB64: b64(signing.slhSk),
    warning: "Owner device only. Signs which claimant key may receive shares. Not a guardian key. Not on the public pack.",
  };
}

/** @param {any} [signing] @param {any} [envelope] @param {any} [claimantPublicKey] */
export function authorizeClaimant(signing, envelope, claimantPublicKey) {
  if (!envelope?.vaultId || !envelope?.packageDigest) return refuse("envelope missing");
  let pk;
  let signer;
  try {
    pk = asPublicKey(claimantPublicKey);
    if (pk.length !== 1184) return refuse("claimant public key is not ML-KEM-768");
    signer = materializeSigning(signing);
  } catch (/** @type {any} */ error) {
    return refuse(error.message);
  }
  const body = {
    type: CLAIMANT_AUTH_TYPE,
    vaultId: envelope.vaultId,
    epoch: envelope.epoch,
    packageDigest: envelope.packageDigest,
    claimantFingerprint: claimantFingerprint(pk),
    nonce: b64(random(16)),
  };
  return { ok: true, auth: { ...body, signatures: signBody(body, signer) } };
}

/** @param {any} [auth] @param {any} [envelope] */
export function verifyClaimantAuth(auth, envelope) {
  const fail = /** @param {any} [detail] */ (detail) => ({ ok: false, detail, claimantFingerprint: "", nonce: "" });
  if (!auth || auth.type !== CLAIMANT_AUTH_TYPE) return fail("claimant authorization missing");
  const { signatures, ...body } = auth;
  if (body.vaultId !== envelope.vaultId || body.epoch !== envelope.epoch || body.packageDigest !== envelope.packageDigest) {
    return fail("authorization is for a different file, epoch, or digest");
  }
  if (!body.claimantFingerprint || !body.nonce) return fail("authorization is incomplete");
  const checked = verifySignatures(body, signatures, envelope.registry ?? []);
  if (!checked.ok) return fail(checked.detail);
  return { ok: true, detail: "", claimantFingerprint: body.claimantFingerprint, nonce: body.nonce };
}

/** @param {any} [session] @param {any} [claimantPublicKey] */
export function authorizeOnSession(session, claimantPublicKey) {
  return authorizeClaimant(session.signing, currentEnvelope(session), claimantPublicKey);
}

/** @param {any} [ownerSigning] @param {any} [publicPack] @param {any} [claimantPublicKey] */
export function authorizeFromOwner(ownerSigning, publicPack, claimantPublicKey) {
  if (!publicPack?.envelope) return refuse("public pack missing");
  return authorizeClaimant(ownerSigning, publicPack.envelope, claimantPublicKey);
}

/** @param {any} [parts] */
function infoFor(parts) {
  return utf8(["qv-key-continuity@1", ...parts].join("|"));
}

/** @param {any} [kek] @param {any} [plaintext] */
function wrapKey(kek, plaintext) {
  return aeskw(kek).encrypt(plaintext);
}

/** @param {any} [kek] @param {any} [ciphertext] */
function unwrapKey(kek, ciphertext) {
  return aeskw(kek).decrypt(ciphertext);
}

/** @param {any} [kek] @param {any} [share] */
function wrapShare(kek, share) {
  return aeskwp(kek).encrypt(share);
}

/** @param {any} [kek] @param {any} [ciphertext] */
function unwrapShare(kek, ciphertext) {
  return aeskwp(kek).decrypt(ciphertext);
}

/** @param {any} [ikm] @param {any} [salt] @param {any} [parts] */
function derive(ikm, salt, parts) {
  return hkdf(sha384, ikm, salt, infoFor(parts), 32);
}

/** @param {any} [dek] @param {any} [plaintext] */
function sealFile(dek, plaintext) {
  const nonce = random(12);
  const ciphertext = gcm(dek, nonce).encrypt(utf8(plaintext));
  const packageDigest = digestBytes(canonical({ ciphertext: b64(ciphertext), nonce: b64(nonce) }));
  return { nonce, ciphertext, packageDigest };
}

/** @param {any} [dek] @param {any} [nonce] @param {any} [ciphertext] */
function openFile(dek, nonce, ciphertext) {
  const plain = gcm(dek, nonce).decrypt(ciphertext);
  return new TextDecoder().decode(plain);
}

/** @param {any} [plaintext] */
function commitmentOf(plaintext) {
  return digestBytes(utf8(plaintext));
}

/** @param {any} [body] @param {any} [signing] */
function signBody(body, signing) {
  const bytes = utf8(canonical(body));
  return {
    label: "SIMULATED_DUAL_SIGNATURE",
    message: "Both signatures are over these canonical bytes. They were produced in one process, not two devices.",
    mlDsa65: { algorithm: DSA_ID, keyId: signing.dsaId, publicKey: b64(signing.dsaPk), value: b64(ml_dsa65.sign(bytes, signing.dsaSk)) },
    slhDsa: { algorithm: SLH_ID, keyId: signing.slhId, publicKey: b64(signing.slhPk), value: b64(slh_dsa_sha2_128f.sign(bytes, signing.slhSk)) },
  };
}

/** @param {any} [body] @param {any} [signatures] @param {any} [registry] */
function verifySignatures(body, signatures, registry) {
  if (!signatures?.mlDsa65 || !signatures?.slhDsa) return refuse("both signatures are required");
  if (!ALLOWED_SIGNATURES.includes(signatures.mlDsa65.algorithm) || signatures.mlDsa65.algorithm !== DSA_ID) {
    return refuse("unknown or downgraded ML-DSA algorithm");
  }
  if (signatures.slhDsa.algorithm !== SLH_ID) return refuse("unknown or downgraded SLH-DSA algorithm");
  const dsaKey = registry.find(/** @param {any} [item] */ (item) => item.keyId === signatures.mlDsa65.keyId);
  const slhKey = registry.find(/** @param {any} [item] */ (item) => item.keyId === signatures.slhDsa.keyId);
  if (!dsaKey || !slhKey) return refuse("signing key is not in the registry");
  if (dsaKey.state === "COMPROMISED" || slhKey.state === "COMPROMISED") return refuse("signing key is compromised");
  let bytes;
  try {
    bytes = utf8(canonical(body));
  } catch (/** @type {any} */ error) {
    return refuse(error.message);
  }
  const dsaOk = ml_dsa65.verify(unb64(signatures.mlDsa65.value), bytes, unb64(dsaKey.publicKey));
  const slhOk = slh_dsa_sha2_128f.verify(unb64(signatures.slhDsa.value), bytes, unb64(slhKey.publicKey));
  if (!dsaOk || !slhOk) return refuse("a signature did not verify");
  return { ok: true };
}

/** @param {any} [keyId] @param {any} [algorithm] @param {any} [publicKey] @param {any} [state] */
function registryEntry(keyId, algorithm, publicKey, state) {
  return { keyId, algorithm, publicKey: b64(publicKey), state, fingerprint: fingerprint(publicKey) };
}

const epochPads = new WeakMap();
const epochBeacons = new WeakMap();
const epochWitnesses = new WeakMap();

/** @param {...Uint8Array} parts */
function concatBytes(...parts) {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** @param {object} envelope @param {Uint8Array} pad */
function rememberPad(envelope, pad) {
  epochPads.set(envelope, pad);
  return envelope;
}

/** @param {object} envelope @param {Uint8Array} beacon */
function rememberBeacon(envelope, beacon) {
  epochBeacons.set(envelope, beacon);
  return envelope;
}

/** @param {any} [envelope] @param {any} [witness] */
function rememberWitness(envelope, witness) {
  epochWitnesses.set(envelope, witness);
  return envelope;
}

/** @param {any} [value] @param {any} [envelope] */
function asWitness(value, envelope) {
  if (value instanceof Uint8Array && value.length === 32) return value;
  if (typeof value === "string" && value.length > 0) {
    try {
      const bytes = unb64(value);
      if (bytes.length === 32) return bytes;
    } catch {
      return null;
    }
  }
  if (value?.witnessB64) return asWitness(value.witnessB64, null);
  if (envelope && epochWitnesses.has(envelope)) return epochWitnesses.get(envelope);
  return null;
}

/** @param {Uint8Array | string | { beaconB64?: string } | null | undefined} value @param {object | null | undefined} [envelope] */
function asBeacon(value, envelope) {
  if (value instanceof Uint8Array && value.length === 32) return value;
  if (typeof value === "string" && value.length > 0) {
    try {
      const bytes = unb64(value);
      if (bytes.length === 32) return bytes;
    } catch {
      return null;
    }
  }
  if (typeof value === "object" && value && "beaconB64" in value && value.beaconB64) return asBeacon(value.beaconB64, null);
  if (envelope && epochBeacons.has(envelope)) return epochBeacons.get(envelope);
  return null;
}

/** @param {Uint8Array | string | { padB64?: string } | null | undefined} value @param {object | null | undefined} [envelope] */
function asPad(value, envelope) {
  if (value instanceof Uint8Array && value.length === 32) return value;
  if (typeof value === "string" && value.length > 0) {
    try {
      const bytes = unb64(value);
      if (bytes.length === 32) return bytes;
    } catch {
      return null;
    }
  }
  if (typeof value === "object" && value && "padB64" in value && value.padB64) return asPad(value.padB64, null);
  if (envelope && epochPads.has(envelope)) return epochPads.get(envelope);
  return null;
}

/** @param {any} [vaultId] @param {any} [epoch] @param {any} [shares] */
function padShareFiles(vaultId, epoch, shares) {
  return shares.map(/** @param {any} [share] */ (share) => ({
    type: "qv-pad-share@1",
    vaultId,
    epoch,
    shareB64: b64(share),
    note: "One share does not open this epoch. Two shares do, and only together with the beacon. Not in the public pack.",
  }));
}

/** @param {any} [vaultId] @param {any} [epoch] @param {any} [shares] */
function beaconShareFiles(vaultId, epoch, shares) {
  return shares.map(/** @param {any} [share] */ (share) => ({
    type: "qv-beacon-share@1",
    vaultId,
    epoch,
    shareB64: b64(share),
    note: "Not the pad. One beacon share does not open this epoch. Two do, and only together with the pad.",
  }));
}

/** @param {any} [vaultId] @param {any} [epoch] @param {any} [beacon] */
function beaconFile(vaultId, epoch, beacon) {
  return {
    type: "qv-epoch-beacon@1",
    vaultId,
    epoch,
    beaconB64: b64(beacon),
    note: "Not in the public pack and not the witness. A saved pad and this beacon do not open the epoch without the witness.",
  };
}

/** @param {any} [vaultId] @param {any} [epoch] @param {any} [shares] */
function witnessShareFiles(vaultId, epoch, shares) {
  return shares.map(/** @param {any} [share] */ (share) => ({
    type: "qv-witness-share@1",
    vaultId,
    epoch,
    shareB64: b64(share),
    note: "Not the pad and not the beacon. One share does not open this epoch. Two do, and only together with the pad and the beacon.",
  }));
}

/** @param {any} [vaultId] @param {any} [epoch] @param {any} [witness] */
function witnessFile(vaultId, epoch, witness) {
  return {
    type: "qv-epoch-witness@1",
    vaultId,
    epoch,
    witnessB64: b64(witness),
    note: "Not in the public pack. A saved pad and a saved beacon do not open this epoch without this witness.",
  };
}

/** @param {Uint8Array | string | { padB64?: string, shareB64?: string, shares?: unknown[] } | unknown[] | null | undefined} value @param {object | null | undefined} [envelope] */
async function resolvePad(value, envelope) {
  const direct = Array.isArray(value) ? null : asPad(/** @type {any} */ (value), envelope);
  if (direct) return direct;
  const list = Array.isArray(value) ? value : /** @type {any} */ (value)?.shares;
  if (!Array.isArray(list) || list.length < 2) return null;
  const shares = [];
  for (const item of list) {
    try {
      const bytes = item instanceof Uint8Array ? item : unb64(typeof item === "string" ? item : item?.shareB64);
      if (!(bytes instanceof Uint8Array) || bytes.length < 2) return null;
      shares.push(bytes);
    } catch {
      return null;
    }
  }
  if (new Set(shares.map((share) => share[share.length - 1])).size < 2) return null;
  try {
    const pad = await combine(shares);
    return pad.length === 32 ? pad : null;
  } catch {
    return null;
  }
}

/** @param {any} [value] @param {any} [envelope] */
async function resolveWitness(value, envelope) {
  const direct = asWitness(value, envelope);
  if (direct) return direct;
  return resolvePad(value, null);
}

/** @param {any} [value] @param {any} [envelope] */
async function resolveBeacon(value, envelope) {
  const direct = asBeacon(value, envelope);
  if (direct) return direct;
  return resolvePad(value, null);
}

/** @param {any} [dek] @param {any} [vaultId] @param {any} [epoch] @param {any} [packageDigest] @param {any} [guardians] */
async function recoveryMaterial(dek, vaultId, epoch, packageDigest, guardians) {
  const root = random(32);
  const pad = random(32);
  const beacon = random(32);
  const witness = random(32);
  const shares = await split(root, 3, 2);
  const padShares = await split(pad, 3, 2);
  const beaconShares = await split(beacon, 3, 2);
  const witnessShares = await split(witness, 3, 2);
  const recoverySalt = random(32);
  const recoveryKek = derive(concatBytes(root, pad, beacon, witness), recoverySalt, [vaultId, String(epoch), packageDigest, "recovery-root", "AES-KW"]);
  const wrappedDek = wrapKey(recoveryKek, dek);
  const wrappedShares = guardians.map(/** @param {any} [guardian] @param {any} [index] */ (guardian, index) => {
    const salt = random(32);
    const { cipherText, sharedSecret } = ml_kem768.encapsulate(guardian.publicKey);
    const kek = derive(sharedSecret, salt, [vaultId, String(epoch), packageDigest, guardian.fingerprint, String(index + 1), "AES-KWP"]);
    return {
      index: index + 1,
      guardianId: guardian.id,
      guardianFingerprint: guardian.fingerprint,
      state: "ACTIVE",
      kemCiphertext: b64(cipherText),
      salt: b64(salt),
      wrappedShare: b64(wrapShare(kek, shares[index])),
    };
  });
  return { root, recoverySalt, wrappedDek, wrappedShares, pad, padShares, beacon, beaconShares, witness, witnessShares, padDigest: digestBytes(pad), beaconDigest: digestBytes(beacon), witnessDigest: digestBytes(witness) };
}

/** @param {any} [dek] @param {any} [vaultId] @param {any} [epoch] @param {any} [packageDigest] @param {any} [recipient] */
function primaryWrap(dek, vaultId, epoch, packageDigest, recipient) {
  const salt = random(32);
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(recipient.publicKey);
  const kek = derive(sharedSecret, salt, [vaultId, String(epoch), packageDigest, recipient.fingerprint, "primary", "AES-KW"]);
  return {
    recipientId: recipient.id,
    recipientFingerprint: recipient.fingerprint,
    kemCiphertext: b64(cipherText),
    salt: b64(salt),
    wrappedDek: b64(wrapKey(kek, dek)),
    algorithm: "AES-KW",
  };
}

/** @param {any} [input] */
function publicBody(input) {
  return {
    type: ENVELOPE_TYPE,
    environment: "synthetic",
    liveProvider: false,
    dualSignature: "SIMULATED_DUAL_SIGNATURE",
    vaultId: input.vaultId,
    epoch: input.epoch,
    packageDigest: input.packageDigest,
    nonce: b64(input.nonce),
    ciphertext: b64(input.ciphertext),
    algorithms: {
      file: "AES-256-GCM",
      kem: "ML-KEM-768",
      kdf: "HKDF-SHA-384",
      keyWrap: "AES-KW",
      shareWrap: "AES-KWP",
      signatures: [DSA_ID, SLH_ID],
      slhNote: "SLH-DSA-SHA2-128f is category 1, not a strength match for ML-DSA-65.",
    },
    threshold: { t: 2, n: 3 },
    deal: "OWNER_DEALT_NOT_DKG",
    primaryWrap: input.primaryWrap,
    recoveryWrap: {
      algorithm: "AES-KW",
      salt: b64(input.recoverySalt),
      wrappedDek: b64(input.wrappedDek),
      padDigest: input.padDigest,
      beaconDigest: input.beaconDigest,
      witnessDigest: input.witnessDigest,
    },
    shares: input.wrappedShares,
    registry: input.registry,
    previousEnvelopeDigest: input.previousEnvelopeDigest,
    spentAuthorizations: input.spentAuthorizations ?? [],
    recoveryReceipt: input.recoveryReceipt ?? null,
    ...(input.lineage ? { lineage: input.lineage } : {}),
    anchor: {
      mode: "local-synthetic",
      digest: null,
      note: "A hash anchor does not store the file, the DEK, or the shares.",
    },
    externalProof: "unavailable",
    limits: [
      "synthetic file only",
      "one-process dual signature, not two devices",
      "owner deals the recovery root; this is not DKG and not Feldman VSS",
      "the recovery unwrap needs an epoch pad, an epoch beacon, and an epoch witness; none of them is in this envelope",
      "a saved pad and a saved beacon do not open this epoch without the witness",
      "not an independent audit",
      "not a customer or a paid pilot",
      "vault@2 bytes are not modified",
    ],
  };
}

/** @param {any} [body] @param {any} [signing] @param {any} [pad] @param {any} [beacon] @param {any} [witness] @param {Uint8Array} [dek] */
function finishEnvelope(body, signing, pad, beacon, witness, dek) {
  if (dek) body = { ...body, successor: makeSuccessor(dek, body.vaultId, body.epoch, signing) };
  const digest = digestBytes(utf8(canonical(body)));
  const signed = { ...body, anchor: { ...body.anchor, digest } };
  const signatures = signBody(signed, signing);
  const envelope = { ...signed, signatures, envelopeDigest: digestBytes(utf8(canonical(signed))) };
  if (pad) rememberPad(envelope, pad);
  if (beacon) rememberBeacon(envelope, beacon);
  if (witness) rememberWitness(envelope, witness);
  return envelope;
}

export async function createSession(plaintext = "synthetic-canary-qvitrn") {
  const dek = random(32);
  const sealed = sealFile(dek, plaintext);
  const vaultId = `synthetic-${hex(random(8))}`;
  const primary = ml_kem768.keygen();
  const guardians = [1, 2, 3].map((index) => {
    const keys = ml_kem768.keygen();
    return { id: `guardian-${index}`, index, publicKey: keys.publicKey, secretKey: keys.secretKey, fingerprint: fingerprint(keys.publicKey), state: "ACTIVE" };
  });
  const dsa = ml_dsa65.keygen();
  const slh = slh_dsa_sha2_128f.keygen();
  const signing = { dsaId: "dsa-demo-1", dsaPk: dsa.publicKey, dsaSk: dsa.secretKey, slhId: "slh-demo-1", slhPk: slh.publicKey, slhSk: slh.secretKey };
  const recipient = { id: "owner-1", publicKey: primary.publicKey, fingerprint: fingerprint(primary.publicKey) };
  const recovery = await recoveryMaterial(dek, vaultId, 1, sealed.packageDigest, guardians);
  const registry = [
    registryEntry(signing.dsaId, DSA_ID, signing.dsaPk, "ACTIVE"),
    registryEntry(signing.slhId, SLH_ID, signing.slhPk, "ACTIVE"),
    registryEntry("owner-1", "ML-KEM-768", primary.publicKey, "ACTIVE"),
    ...guardians.map((guardian) => registryEntry(guardian.id, "ML-KEM-768", guardian.publicKey, "ACTIVE")),
  ];
  const envelope = finishEnvelope(
    publicBody({
      vaultId,
      epoch: 1,
      packageDigest: sealed.packageDigest,
      nonce: sealed.nonce,
      ciphertext: sealed.ciphertext,
      primaryWrap: primaryWrap(dek, vaultId, 1, sealed.packageDigest, recipient),
      recoverySalt: recovery.recoverySalt,
      wrappedDek: recovery.wrappedDek,
      wrappedShares: recovery.wrappedShares,
      padDigest: recovery.padDigest,
      beaconDigest: recovery.beaconDigest,
      witnessDigest: recovery.witnessDigest,
      registry,
      previousEnvelopeDigest: null,
    }),
    signing,
    recovery.pad,
    recovery.beacon,
    recovery.witness,
    dek,
  );
  return {
    label: "SIMULATED PILOT — TESTNET CREDITS ARE NOT MONEY — NO CUSTOMER",
    environment: "synthetic",
    liveProvider: false,
    oneTab: true,
    plaintext,
    vaultId,
    epoch: 1,
    dek,
    nonce: sealed.nonce,
    ciphertext: sealed.ciphertext,
    packageDigest: sealed.packageDigest,
    primarySk: primary.secretKey,
    primaryPk: primary.publicKey,
    guardians,
    signing,
    trust: pinEnvelopeSigner(signing),
    registry,
    envelopes: [envelope],
    epochPad: recovery.pad,
    epochBeacon: recovery.beacon,
    epochWitness: recovery.witness,
    primaryDisabled: false,
  };
}

/** @param {any} [session] */
export function currentEnvelope(session) {
  return session.envelopes[session.envelopes.length - 1];
}

/** @param {any} [session] */
export function openWithPrimary(session) {
  if (session.primaryDisabled) return refuse("primary test key is disabled");
  try {
    const envelope = currentEnvelope(session);
    const wrap = envelope.primaryWrap;
    const shared = ml_kem768.decapsulate(unb64(wrap.kemCiphertext), session.primarySk);
    const kek = derive(shared, unb64(wrap.salt), [session.vaultId, String(envelope.epoch), session.packageDigest, wrap.recipientFingerprint, "primary", "AES-KW"]);
    const dek = unwrapKey(kek, unb64(wrap.wrappedDek));
    const plain = openFile(dek, unb64(envelope.nonce), unb64(envelope.ciphertext));
    const matched = session.plaintext == null || plain === session.plaintext;
    return { ok: matched, plaintext: plain, detail: matched ? "primary key opened the synthetic file" : "plaintext mismatch" };
  } catch {
    return refuse("primary open failed");
  }
}

/** @param {any} [session] @param {any} [index] */
function guardianByIndex(session, index) {
  return session.guardians.find(/** @param {any} [item] */ (item) => item.index === index);
}

/** @param {any} [session] @param {any} [index] @param {any} [claimantPublicKey] @param {any} [auth] */
export function releaseShare(session, index, claimantPublicKey, auth) {
  const envelope = currentEnvelope(session);
  const guardian = guardianByIndex(session, index);
  const record = envelope.shares.find(/** @param {any} [item] */ (item) => item.index === index);
  if (!guardian || !record) return refuse("guardian missing");
  if (guardian.state !== "ACTIVE" || record.state !== "ACTIVE") return refuse("guardian is not active");
  if (guardian.fingerprint !== record.guardianFingerprint) return refuse("guardian key does not match this epoch's share");
  const checked = verifyClaimantAuth(auth, envelope);
  if (!checked.ok) return checked;
  let claimantKey;
  try {
    claimantKey = asPublicKey(claimantPublicKey);
  } catch (/** @type {any} */ error) {
    return refuse(error.message);
  }
  if (claimantFingerprint(claimantKey) !== checked.claimantFingerprint) {
    return refuse("claimant key does not match the authorization");
  }
  const spent = session.spentAuth instanceof Set ? session.spentAuth : (session.spentAuth = new Set());
  const spentKey = `${guardian.fingerprint}|${checked.nonce}`;
  if (spent.has(spentKey)) return refuse("this guardian already released for that authorization");
  let share;
  try {
    const shared = ml_kem768.decapsulate(unb64(record.kemCiphertext), guardian.secretKey);
    const kek = derive(shared, unb64(record.salt), [envelope.vaultId, String(envelope.epoch), envelope.packageDigest, guardian.fingerprint, String(index), "AES-KWP"]);
    share = unwrapShare(kek, unb64(record.wrappedShare));
  } catch {
    return refuse("share unwrap failed");
  }
  spent.add(spentKey);
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(claimantKey);
  const sessionSalt = random(32);
  const sessionKek = derive(sharedSecret, sessionSalt, [envelope.vaultId, String(envelope.epoch), envelope.packageDigest, "claimant-session", String(index), checked.claimantFingerprint, checked.nonce, "AES-KWP"]);
  return {
    ok: true,
    index,
    vaultId: envelope.vaultId,
    epoch: envelope.epoch,
    packageDigest: envelope.packageDigest,
    claimantFingerprint: checked.claimantFingerprint,
    authNonce: checked.nonce,
    kemCiphertext: b64(cipherText),
    salt: b64(sessionSalt),
    wrappedShare: b64(wrapShare(sessionKek, share)),
  };
}

/** @param {any} [session] @param {any} [releases] @param {any} [claimantSecretKey] */
export async function recoverWithReleases(session, releases, claimantSecretKey) {
  const envelope = currentEnvelope(session);
  const opened = await reconstructFromReleases(envelope, releases, claimantSecretKey, session.epochPad, session.epochBeacon, session.epochWitness);
  if (!opened.ok) return opened;
  const matched = session.plaintext == null || opened.plaintext === session.plaintext;
  return {
    ok: matched,
    plaintext: opened.plaintext,
    packageDigest: session.packageDigest,
    detail: matched ? "2-of-3 recovery opened the synthetic file" : "plaintext mismatch",
  };
}

/** @param {any} [session] */
export async function rotateRecipient(session) {
  const before = session.ciphertext.slice();
  const beforeDigest = session.packageDigest;
  const beforeAnchor = currentEnvelope(session).anchor.digest;
  const nextKeys = ml_kem768.keygen();
  const epoch = session.epoch + 1;
  session.epoch = epoch;
  const recipient = { id: `owner-${epoch}`, publicKey: nextKeys.publicKey, fingerprint: fingerprint(nextKeys.publicKey) };
  const registry = session.registry.map(/** @param {any} [item] */ (item) => (item.keyId === "owner-1" || item.keyId.startsWith("owner-") ? { ...item, state: item.state === "ACTIVE" ? "RETIRED" : item.state } : item));
  registry.push(registryEntry(recipient.id, "ML-KEM-768", nextKeys.publicKey, "ACTIVE"));
  const recovery = await recoveryMaterial(session.dek, session.vaultId, epoch, session.packageDigest, session.guardians);
  const envelope = finishEnvelope(
    publicBody({
      vaultId: session.vaultId,
      epoch,
      packageDigest: session.packageDigest,
      nonce: session.nonce,
      ciphertext: session.ciphertext,
      primaryWrap: primaryWrap(session.dek, session.vaultId, epoch, session.packageDigest, recipient),
      recoverySalt: recovery.recoverySalt,
      wrappedDek: recovery.wrappedDek,
      wrappedShares: recovery.wrappedShares,
      padDigest: recovery.padDigest,
      beaconDigest: recovery.beaconDigest,
      witnessDigest: recovery.witnessDigest,
      registry,
      previousEnvelopeDigest: currentEnvelope(session).envelopeDigest,
    }),
    session.signing,
    recovery.pad,
    recovery.beacon,
    recovery.witness,
    session.dek,
  );
  session.primarySk = nextKeys.secretKey;
  session.primaryPk = nextKeys.publicKey;
  session.epochPad = recovery.pad;
  session.epochBeacon = recovery.beacon;
  session.epochWitness = recovery.witness;
  session.registry = registry;
  session.envelopes.push(envelope);
  const unchanged = bytesToHex(before) === bytesToHex(session.ciphertext) && session.packageDigest === beforeDigest;
  return { ok: unchanged && envelope.anchor.digest !== beforeAnchor, ciphertextUnchanged: unchanged, previousAnchor: beforeAnchor, detail: "rotation changed the sidecar only" };
}

/** @param {any} [session] */
export async function compromise(session) {
  const oldDek = session.dek.slice();
  const oldNonce = session.nonce.slice();
  const oldCiphertext = session.ciphertext.slice();
  const oldDigest = session.packageDigest;
  const stillOpens = openFile(oldDek, oldNonce, oldCiphertext) === session.plaintext;
  const dek = random(32);
  const sealed = sealFile(dek, session.plaintext);
  session.dek = dek;
  session.nonce = sealed.nonce;
  session.ciphertext = sealed.ciphertext;
  session.packageDigest = sealed.packageDigest;
  session.epoch += 1;
  const recipient = { id: `owner-${session.epoch}`, publicKey: session.primaryPk, fingerprint: fingerprint(session.primaryPk) };
  const recovery = await recoveryMaterial(dek, session.vaultId, session.epoch, sealed.packageDigest, session.guardians);
  const envelope = finishEnvelope(
    publicBody({
      vaultId: session.vaultId,
      epoch: session.epoch,
      packageDigest: sealed.packageDigest,
      nonce: sealed.nonce,
      ciphertext: sealed.ciphertext,
      primaryWrap: primaryWrap(dek, session.vaultId, session.epoch, sealed.packageDigest, recipient),
      recoverySalt: recovery.recoverySalt,
      wrappedDek: recovery.wrappedDek,
      wrappedShares: recovery.wrappedShares,
      padDigest: recovery.padDigest,
      beaconDigest: recovery.beaconDigest,
      witnessDigest: recovery.witnessDigest,
      registry: session.registry,
      previousEnvelopeDigest: currentEnvelope(session).envelopeDigest,
    }),
    session.signing,
    recovery.pad,
    recovery.beacon,
    recovery.witness,
    dek,
  );
  envelope.supersedes = oldDigest;
  session.epochPad = recovery.pad;
  session.epochBeacon = recovery.beacon;
  session.epochWitness = recovery.witness;
  envelope.compromise = "Rewrap of the old DEK is not a remedy. Old ciphertext copies cannot be recalled.";
  session.envelopes.push(envelope);
  session.primaryDisabled = false;
  return {
    ok: sealed.packageDigest !== oldDigest && stillOpens,
    oldDigest,
    newDigest: sealed.packageDigest,
    oldCopyStillDecryptable: stillOpens,
    detail: "New DEK and nonce. The old ciphertext copy still opens with the exposed DEK. It cannot be recalled.",
  };
}

/** @param {any} [session] */
export function toPublicBundle(session) {
  const envelope = currentEnvelope(session);
  return {
    type: "qv-continuity-bundle@1",
    label: session.label,
    environment: "synthetic",
    liveProvider: false,
    oneTab: true,
    envelope,
    verifier: "node src/lib/continuity/verify-bundle.mjs <bundle.json>",
    missing: ["mirror file bytes are not assumed", "no RFC 3161 timestamp", "no independent review"],
  };
}

/**
 * Check an envelope. With `trust` (a trust root the file does not carry), both signing keys must be pinned there.
 * Without it the pass is labelled "self-consistent only": the keys came with the file.
 * @param {any} [bundle]
 * @param {any} [trust]
 * @returns {{ ok: boolean, checks: Record<string, boolean>, detail: string, assurance: string, limits?: any, ignored?: any }}
 */
export function verifyBundle(bundle, trust) {
  const envelope = bundle?.envelope ?? bundle;
  if (!envelope || envelope.type !== ENVELOPE_TYPE) return { ok: false, checks: { package_integrity: false }, detail: "not a continuity envelope", assurance: "none" };
  const { signatures, envelopeDigest, supersedes, compromise: compromiseNote, ...body } = envelope;
  let canonicalBody = "";
  try {
    canonicalBody = canonical(body);
    assertNoDuplicateKeys(canonicalBody);
  } catch (/** @type {any} */ error) {
    return { ok: false, checks: { package_integrity: false }, detail: error.message, assurance: "none" };
  }
  const pre = { ...body, anchor: { ...body.anchor, digest: null } };
  const signature = verifySignatures(body, signatures, body.registry ?? []);
  const pinnedBy = trust ? signerPinned(signatures, body.registry ?? [], trust, body) : 0;
  const pinned = Boolean(pinnedBy);
  const checks = {
    package_integrity: envelopeDigest === digestBytes(utf8(canonicalBody)) && body.anchor?.digest === digestBytes(utf8(canonical(pre))),
    both_signatures: signature.ok,
    signer_pinned: pinned,
    live_provider_off: body.liveProvider === false,
    external_proof_unavailable: body.externalProof === "unavailable",
    synthetic_only: body.environment === "synthetic",
  };
  const ok = Boolean(checks.package_integrity && checks.both_signatures && (!trust || pinned));
  let detail = signature.ok ? "both demo signatures matched the canonical envelope" : signature.detail;
  if (signature.ok && trust && !pinned) detail = "envelope signing keys are not pinned in your trust root";
  else if (signature.ok && trust) detail = pinnedBy === "direct" ? `${detail}; signing keys pinned to trust root ${shortOwner(trust)}` : `${detail}; signing keys reached from trust root ${shortOwner(trust)} through ${pinnedBy} signed handover${pinnedBy === 1 ? "" : "s"}`;
  else if (signature.ok) detail = `${detail}; ${SELF_CONSISTENT}`;
  return {
    ok,
    checks,
    assurance: !ok ? "none" : trust ? "pinned" : "self-consistent only",
    detail,
    limits: body.limits ?? [],
    ignored: { supersedes, compromiseNote },
  };
}

/** @param {any} [session] */
export function exportProfileKits(session) {
  const envelope = currentEnvelope(session);
  const publicPack = {
    type: "qv-profile-public@1",
    label: "SIMULATED PILOT — TESTNET CREDITS ARE NOT MONEY — NO CUSTOMER",
    environment: "synthetic",
    liveProvider: false,
    ceremony: "profile-artifact-exchange",
    provenIndependentDevices: false,
    plaintextCommitment: commitmentOf(session.plaintext),
    envelope,
    note: "This pack has no DEK, no ML-KEM private key, and no guardian secret. Move each guardian kit to its own browser profile. An automated run that creates the keys in one process is not a three-device ceremony.",
  };
  const kits = session.guardians.map(/** @param {any} [guardian] */ (guardian) => ({
    type: "qv-guardian-kit@1",
    role: "guardian",
    id: guardian.id,
    index: guardian.index,
    fingerprint: guardian.fingerprint,
    state: guardian.state,
    secretKeyB64: b64(guardian.secretKey),
    publicEnvelope: envelope,
    warning: "Keep this file in one browser profile. Do not send it to the server.",
  }));
  return { publicPack, kits };
}

/** @param {any} [kit] @param {any} [claimantPublicKey] @param {any} [auth] */
export function guardianReleaseFromKit(kit, claimantPublicKey, auth) {
  if (!kit || kit.type !== "qv-guardian-kit@1") return refuse("not a guardian kit");
  const standIn = {
    guardians: [{
      id: kit.id,
      index: kit.index,
      fingerprint: kit.fingerprint,
      state: kit.state || "ACTIVE",
      secretKey: unb64(kit.secretKeyB64),
    }],
    envelopes: [kit.publicEnvelope],
    spentAuth: kit.spentAuth instanceof Set ? kit.spentAuth : new Set(),
  };
  return releaseShare(standIn, kit.index, claimantPublicKey, auth);
}

/** @param {any} [envelope] @param {any} [successor] */
function superseded(envelope, successor) {
  const next = successor?.envelope ?? successor;
  if (!next) return null;
  if (next.type !== ENVELOPE_TYPE) return refuse("successor is not an envelope");
  const verdict = verifyBundle({ envelope: next });
  if (!verdict.ok) return refuse("successor signatures did not verify");
  if (next.previousEnvelopeDigest === envelope?.envelopeDigest && next.vaultId === envelope?.vaultId && next.epoch > envelope.epoch) {
    return refuse("this envelope was superseded. The successor is the current pack.");
  }
  return null;
}

/** @param {any} [publicPack] @param {any} [releases] @param {any} [claimantSecretKey] @param {any} [successor] @param {any} [epochPad] @param {any} [epochBeacon] @param {any} [epochWitness] @param {any} [trust] */
export async function claimantOpenFromPack(publicPack, releases, claimantSecretKey, successor, epochPad, epochBeacon, epochWitness, trust) {
  const blocked = superseded(publicPack?.envelope, successor);
  if (blocked) return blocked;
  if (!publicPack || publicPack.type !== "qv-profile-public@1") return refuse("not a public profile pack");
  const verdict = verifyBundle({ envelope: publicPack.envelope }, trust);
  if (!verdict.ok) return refuse(verdict.detail || "envelope signatures did not verify");
  const opened = await recoverWithReleases(
    {
      plaintext: null,
      packageDigest: publicPack.envelope.packageDigest,
      envelopes: [publicPack.envelope],
      epochPad: asPad(epochPad, publicPack.envelope) ?? epochPad,
      epochBeacon: asBeacon(epochBeacon, publicPack.envelope) ?? epochBeacon,
      epochWitness: asWitness(epochWitness, publicPack.envelope) ?? epochWitness,
    },
    releases,
    claimantSecretKey,
  );
  if (typeof opened.plaintext !== "string") return opened;
  if (publicPack.plaintextCommitment && commitmentOf(opened.plaintext) !== publicPack.plaintextCommitment) {
    return refuse("plaintext commitment did not match");
  }
  return { ...opened, ok: true, assurance: verdict.assurance };
}

export async function rehearseProfiles(plaintext = "synthetic-canary-qvitrn") {
  const session = await createSession(plaintext);
  const { publicPack, kits } = exportProfileKits(session);
  const publicText = JSON.stringify(publicPack);
  const leaked = /secretKey|primarySk|dekB64/.test(publicText);
  const claimant = ml_kem768.keygen();
  const auth = authorizeClaimant(session.signing, currentEnvelope(session), claimant.publicKey);
  const one = guardianReleaseFromKit(kits[0], claimant.publicKey, auth.auth);
  const alone = await claimantOpenFromPack(publicPack, [one], claimant.secretKey);
  const second = guardianReleaseFromKit(kits[1], claimant.publicKey, auth.auth);
  const opened = await claimantOpenFromPack(publicPack, [one, second], claimant.secretKey);
  const steps = [
    { id: "public-pack-has-no-secret", expected: "clean", actual: leaked ? "leaked" : "clean", ok: leaked === false, network: false },
    { id: "profile-one-share", expected: "fail", actual: alone.ok ? "opened" : "fail", ok: alone.ok === false, network: false },
    { id: "profile-pair-1-2", expected: "open", actual: opened.ok ? "open" : opened.detail, ok: opened.ok === true && opened.plaintext === plaintext, network: false },
  ];
  return {
    steps,
    provenIndependentDevices: false,
    ceremony: "ONE_PROCESS_CREATED_KEYS_THEN_SPLIT_ARTIFACTS",
    gates: [
      { id: "profile-artifact-exchange", result: steps.every((step) => step.ok) ? "PASS" : "FAIL", evidence: "two kits opened the synthetic file; one kit failed" },
      { id: "multi-device-ceremony", result: "UNKNOWN", evidence: "keys were created in one process; three separately controlled devices have not been recorded" },
      { id: "real-world-validation", result: "UNKNOWN", evidence: "synthetic testnet rehearsal only; not a customer and not a paid pilot" },
    ],
  };
}

export const REHEARSAL_LABEL = "SIMULATED PILOT — TESTNET CREDITS ARE NOT MONEY — NO CUSTOMER";
export const REHEARSAL_TENANT = "rehearsal-testnet-local";

/** @param {any} [index] */
export function createGuardianIdentity(index) {
  const n = Number(index);
  if (![1, 2, 3].includes(n)) return refuse("guardian index must be 1, 2, or 3");
  const keys = ml_kem768.keygen();
  const id = `guardian-${n}`;
  const fp = fingerprint(keys.publicKey);
  return {
    ok: true,
    identity: {
      type: "qv-guardian-identity@1",
      id,
      index: n,
      fingerprint: fp,
      state: "ACTIVE",
      secretKeyB64: b64(keys.secretKey),
      warning: "Keep this identity on the guardian device. Do not send it to a server.",
    },
    publicCard: {
      type: "qv-guardian-public@1",
      id,
      index: n,
      fingerprint: fp,
      state: "ACTIVE",
      publicKeyB64: b64(keys.publicKey),
    },
  };
}

/** @param {any} [card] */
function cardToGuardian(card) {
  if (!card || card.type !== "qv-guardian-public@1") throw new Error("not a guardian public card");
  if (card.secretKeyB64 || card.secretKey) throw new Error("public card carried a secret");
  const publicKey = unb64(card.publicKeyB64);
  if (fingerprint(publicKey) !== card.fingerprint) throw new Error("fingerprint does not match the public key");
  return { id: card.id, index: card.index, publicKey, fingerprint: card.fingerprint, state: card.state || "ACTIVE" };
}

/** @param {any} [plaintext] @param {any} [cards] */
export async function createOwnerPack(plaintext, cards) {
  if (!Array.isArray(cards) || cards.length !== 3) return refuse("three public cards are required");
  let guardians;
  try {
    guardians = cards.map(cardToGuardian).sort((a, b) => a.index - b.index);
  } catch (/** @type {any} */ error) {
    return refuse(error.message);
  }
  if (guardians.map((item) => item.index).join(",") !== "1,2,3") return refuse("cards must be guardians 1, 2, and 3");
  const dek = random(32);
  const sealed = sealFile(dek, plaintext);
  const vaultId = `synthetic-${hex(random(8))}`;
  const primary = ml_kem768.keygen();
  const dsa = ml_dsa65.keygen();
  const slh = slh_dsa_sha2_128f.keygen();
  const signing = { dsaId: "dsa-demo-1", dsaPk: dsa.publicKey, dsaSk: dsa.secretKey, slhId: "slh-demo-1", slhPk: slh.publicKey, slhSk: slh.secretKey };
  const recipient = { id: "owner-1", publicKey: primary.publicKey, fingerprint: fingerprint(primary.publicKey) };
  const recovery = await recoveryMaterial(dek, vaultId, 1, sealed.packageDigest, guardians);
  const registry = [
    registryEntry(signing.dsaId, DSA_ID, signing.dsaPk, "ACTIVE"),
    registryEntry(signing.slhId, SLH_ID, signing.slhPk, "ACTIVE"),
    registryEntry("owner-1", "ML-KEM-768", primary.publicKey, "ACTIVE"),
    ...guardians.map((guardian) => registryEntry(guardian.id, "ML-KEM-768", guardian.publicKey, "ACTIVE")),
  ];
  const envelope = finishEnvelope(
    publicBody({
      vaultId,
      epoch: 1,
      packageDigest: sealed.packageDigest,
      nonce: sealed.nonce,
      ciphertext: sealed.ciphertext,
      primaryWrap: primaryWrap(dek, vaultId, 1, sealed.packageDigest, recipient),
      recoverySalt: recovery.recoverySalt,
      wrappedDek: recovery.wrappedDek,
      wrappedShares: recovery.wrappedShares,
      padDigest: recovery.padDigest,
      beaconDigest: recovery.beaconDigest,
      witnessDigest: recovery.witnessDigest,
      registry,
      previousEnvelopeDigest: null,
    }),
    signing,
    recovery.pad,
    recovery.beacon,
    recovery.witness,
    dek,
  );
  const padShares = padShareFiles(vaultId, 1, recovery.padShares);
  const beaconShares = beaconShareFiles(vaultId, 1, recovery.beaconShares);
  const publicPack = {
    type: "qv-profile-public@1",
    label: REHEARSAL_LABEL,
    tenant: REHEARSAL_TENANT,
    paidPilot: false,
    environment: "synthetic",
    liveProvider: false,
    ceremony: "guardian-public-cards",
    provenIndependentDevices: false,
    plaintextCommitment: commitmentOf(plaintext),
    envelope,
    note: "No DEK and no guardian secret. Each guardian generates a key on their own device and sends only a public card.",
  };
  const published = JSON.stringify(publicPack);
  if (published.includes(b64(recovery.pad)) || published.includes(b64(recovery.beacon)) || published.includes(b64(recovery.witness)) || padShares.some(/** @param {any} [item] */ (item) => published.includes(item.shareB64)) || beaconShares.some(/** @param {any} [item] */ (item) => published.includes(item.shareB64))) {
    return refuse("pad share leaked into the public pack");
  }
  return {
    ok: true,
    epochPad: { type: "qv-epoch-pad@1", vaultId, epoch: 1, padB64: b64(recovery.pad), note: "Not enough on its own. The beacon and the witness are also required." },
    padShares,
    epochBeacon: beaconFile(vaultId, 1, recovery.beacon),
    beaconShares,
    epochWitness: witnessFile(vaultId, 1, recovery.witness),
    witnessShares: witnessShareFiles(vaultId, 1, recovery.witnessShares),
    publicPack,
    ownerKey: {
      type: "qv-owner-primary@1",
      vaultId,
      minEpoch: 1,
      secretKeyB64: b64(primary.secretKey),
      warning: "Owner device only. This is not a guardian key.",
    },
    ownerSigning: exportOwnerSigning(signing),
    trust: pinEnvelopeSigner(signing),
  };
}

/** @param {any} [publicPack] @param {any} [ownerKey] @param {any} [successor] @param {any} [trust] */
export function openPackWithOwnerKey(publicPack, ownerKey, successor, trust) {
  if (!publicPack?.envelope || !ownerKey?.secretKeyB64) return refuse("pack or owner key missing");
  if (Number.isInteger(ownerKey.minEpoch) && publicPack.envelope.epoch < ownerKey.minEpoch) {
    return refuse("this owner key refuses an earlier epoch");
  }
  const blocked = superseded(publicPack.envelope, successor);
  if (blocked) return blocked;
  const verdict = verifyBundle({ envelope: publicPack.envelope }, trust);
  if (!verdict.ok) return refuse(verdict.detail || "envelope signatures did not verify");
  const opened = openWithPrimary({
    primaryDisabled: false,
    primarySk: unb64(ownerKey.secretKeyB64),
    plaintext: null,
    vaultId: publicPack.envelope.vaultId,
    packageDigest: publicPack.envelope.packageDigest,
    envelopes: [publicPack.envelope],
  });
  if (typeof opened.plaintext !== "string") return opened;
  if (publicPack.plaintextCommitment && commitmentOf(opened.plaintext) !== publicPack.plaintextCommitment) {
    return refuse("plaintext commitment did not match");
  }
  return { ...opened, ok: true, assurance: verdict.assurance };
}

/** @param {any} [identity] @param {any} [publicPack] @param {any} [claimantPublicKey] @param {any} [auth] */
export function releaseFromIdentity(identity, publicPack, claimantPublicKey, auth) {
  if (!identity || identity.type !== "qv-guardian-identity@1") return refuse("not a guardian identity");
  if (!publicPack?.envelope) return refuse("public pack missing");
  if (!Array.isArray(identity.spentAuth)) identity.spentAuth = [];
  const spentAuth = new Set(identity.spentAuth);
  const release = guardianReleaseFromKit(
    {
      type: "qv-guardian-kit@1",
      id: identity.id,
      index: identity.index,
      fingerprint: identity.fingerprint,
      state: identity.state || "ACTIVE",
      secretKeyB64: identity.secretKeyB64,
      publicEnvelope: publicPack.envelope,
      spentAuth,
    },
    claimantPublicKey,
    auth,
  );
  identity.spentAuth = [...spentAuth];
  return release;
}

export const SPENT_LOG_TYPE = "qv-spent-log@1";
export const RECOVERY_RECEIPT_TYPE = "qv-recovery-receipt@1";

/** @param {any} [releases] */
export function spentLogFromReleases(releases) {
  if (!Array.isArray(releases) || releases.length === 0) return refuse("no releases");
  const entries = [];
  for (const release of releases) {
    if (!release || release.ok === false || !release.authNonce || !release.index) continue;
    entries.push({
      vaultId: release.vaultId,
      epoch: release.epoch,
      packageDigest: release.packageDigest,
      guardianIndex: release.index,
      authNonce: release.authNonce,
      claimantFingerprint: release.claimantFingerprint,
    });
  }
  if (entries.length === 0) return refuse("releases had no authorization nonce");
  return {
    ok: true,
    log: {
      type: SPENT_LOG_TYPE,
      entries,
      note: "Cooperative. A guardian who does not import this file can still release. A release already sent is not recalled. The log is not a signature.",
    },
  };
}

/** @param {any} [identity] @param {any} [log] */
export function applySpentLog(identity, log) {
  if (!identity || identity.type !== "qv-guardian-identity@1") return refuse("not a guardian identity");
  if (!log || log.type !== SPENT_LOG_TYPE || !Array.isArray(log.entries)) return refuse("not a spent log");
  if (!Array.isArray(identity.spentAuth)) identity.spentAuth = [];
  let added = 0;
  for (const entry of log.entries) {
    if (entry?.guardianIndex !== identity.index || typeof entry.authNonce !== "string" || entry.authNonce.length < 8 || entry.authNonce.length > 80) continue;
    const key = `${identity.fingerprint}|${entry.authNonce}`;
    if (!identity.spentAuth.includes(key)) {
      identity.spentAuth.push(key);
      added += 1;
    }
  }
  return {
    ok: true,
    added,
    detail: added
      ? "This guardian will refuse those authorizations. A copy of this identity that never imported the log still can."
      : "Nothing in that log was for this guardian.",
  };
}

/** @param {any} [envelope] @param {any} [releases] @param {any} [claimantSecretKey] @param {any} [epochPad] @param {any} [epochBeacon] @param {any} [epochWitness] */
async function reconstructFromReleases(envelope, releases, claimantSecretKey, epochPad, epochBeacon, epochWitness) {
  const verdict = verifyBundle({ envelope });
  if (!verdict.ok) return refuse(verdict.detail || "envelope signatures did not verify");
  if (!Array.isArray(releases) || releases.length < 2 || releases.length > 3 || new Set(releases.map((item) => item?.index)).size < 2) {
    return refuse("two distinct guardian releases are required");
  }
  const fingerprints = new Set(releases.map((item) => item?.claimantFingerprint));
  const nonces = new Set(releases.map((item) => item?.authNonce));
  if (fingerprints.size !== 1 || nonces.size !== 1 || !releases[0]?.claimantFingerprint || !releases[0]?.authNonce) {
    return refuse("releases must share one claimant authorization");
  }
  const claimantFingerprintValue = releases[0].claimantFingerprint;
  const authNonce = releases[0].authNonce;
  const shares = [];
  try {
    for (const release of releases) {
      if (!release || release.ok === false) return refuse(release?.detail || "release was not usable");
      if (![1, 2, 3].includes(release.index)) return refuse("two distinct guardian releases are required");
      if (release.vaultId !== envelope.vaultId || release.epoch !== envelope.epoch || release.packageDigest !== envelope.packageDigest) {
        return refuse("release is for a different file, epoch, or digest");
      }
      const shared = ml_kem768.decapsulate(unb64(release.kemCiphertext), claimantSecretKey);
      const kek = derive(shared, unb64(release.salt), [envelope.vaultId, String(envelope.epoch), envelope.packageDigest, "claimant-session", String(release.index), claimantFingerprintValue, authNonce, "AES-KWP"]);
      try {
        shares.push(unwrapShare(kek, unb64(release.wrappedShare)));
      } catch {
        return refuse("claimant could not unwrap a share");
      }
    }
    const root = await combine(shares);
    const pad = await resolvePad(epochPad, envelope);
    if (!pad || digestBytes(pad) !== envelope.recoveryWrap?.padDigest) return refuse("epoch pad missing or wrong");
    const beacon = await resolveBeacon(epochBeacon, envelope);
    if (!beacon || digestBytes(beacon) !== envelope.recoveryWrap?.beaconDigest) return refuse("epoch beacon missing or wrong");
    const witness = await resolveWitness(epochWitness, envelope);
    if (!witness || digestBytes(witness) !== envelope.recoveryWrap?.witnessDigest) return refuse("epoch witness missing or wrong");
    const kek = derive(concatBytes(root, pad, beacon, witness), unb64(envelope.recoveryWrap.salt), [envelope.vaultId, String(envelope.epoch), envelope.packageDigest, "recovery-root", "AES-KW"]);
    const dek = unwrapKey(kek, unb64(envelope.recoveryWrap.wrappedDek));
    const plaintext = openFile(dek, unb64(envelope.nonce), unb64(envelope.ciphertext));
    return {
      ok: true,
      dek,
      plaintext,
      authNonce,
      claimantFingerprint: claimantFingerprintValue,
      indexes: releases.map((item) => item.index),
    };
  } catch {
    return refuse("recovery failed closed");
  }
}

/** @param {any} [publicPack] @param {any} [releases] @param {any} [claimantSecretKey] @param {any} [epochPad] @param {any} [epochBeacon] @param {any} [epochWitness] */
export async function settleRecovery(publicPack, releases, claimantSecretKey, epochPad, epochBeacon, epochWitness) {
  if (!publicPack || publicPack.type !== "qv-profile-public@1") return refuse("not a public profile pack");
  const envelope = publicPack.envelope;
  const prior = verifyBundle({ envelope });
  if (!prior.ok) return refuse(prior.detail || "envelope signatures did not verify");
  const opened = await reconstructFromReleases(envelope, releases, claimantSecretKey, asPad(epochPad, envelope) ?? epochPad, asBeacon(epochBeacon, envelope) ?? epochBeacon, asWitness(epochWitness, envelope) ?? epochWitness);
  if (!opened.ok) return opened;
  if (publicPack.plaintextCommitment && commitmentOf(opened.plaintext) !== publicPack.plaintextCommitment) {
    return refuse("plaintext commitment did not match");
  }
  let guardians;
  try {
    guardians = guardiansFromEnvelope(envelope).filter(/** @param {any} [item] */ (item) => item.state === "ACTIVE");
  } catch (/** @type {any} */ error) {
    return refuse(error.message);
  }
  if (guardians.length !== 3) return refuse("settlement needs three active guardian public keys");
  const epoch = envelope.epoch + 1;
  const primary = ml_kem768.keygen();
  // Sign the new epoch with the successor keys the previous (pinned) signer named and sealed under the file key.
  // Packs made before handovers existed have no successor: fresh keys, and the pass stays self-consistent only.
  const handed = openSuccessor(envelope, opened.dek);
  const lineage = handed ? [...(Array.isArray(envelope.lineage) ? envelope.lineage : []), handoverPublic(envelope.successor)] : undefined;
  const fresh = handed ? null : { dsa: ml_dsa65.keygen(), slh: slh_dsa_sha2_128f.keygen() };
  const signing = handed ?? {
    dsaId: `dsa-e${epoch}`,
    dsaPk: /** @type {any} */ (fresh).dsa.publicKey,
    dsaSk: /** @type {any} */ (fresh).dsa.secretKey,
    slhId: `slh-e${epoch}`,
    slhPk: /** @type {any} */ (fresh).slh.publicKey,
    slhSk: /** @type {any} */ (fresh).slh.secretKey,
  };
  const recipient = { id: `holder-e${epoch}`, publicKey: primary.publicKey, fingerprint: fingerprint(primary.publicKey) };
  const registry = (envelope.registry || []).map(/** @param {any} [item] */ (item) => {
    const retiring = item.algorithm === DSA_ID || item.algorithm === SLH_ID || item.keyId === envelope.primaryWrap?.recipientId;
    if (retiring && item.state === "ACTIVE") return { ...item, state: "RETIRED" };
    return item;
  });
  registry.push(registryEntry(signing.dsaId, DSA_ID, signing.dsaPk, "ACTIVE"));
  registry.push(registryEntry(signing.slhId, SLH_ID, signing.slhPk, "ACTIVE"));
  registry.push(registryEntry(recipient.id, "ML-KEM-768", primary.publicKey, "ACTIVE"));
  const guardianIndexes = [...opened.indexes].sort((a, b) => a - b);
  const recoveryReceipt = {
    type: RECOVERY_RECEIPT_TYPE,
    fromEpoch: envelope.epoch,
    spentNonce: opened.authNonce,
    claimantFingerprint: opened.claimantFingerprint,
    guardianIndexes,
    recall: "A public copy does not open from the pad and the beacon. The witness is a third file. A person who saved all three can still open that epoch.",
  };
  const recovery = await recoveryMaterial(opened.dek, envelope.vaultId, epoch, envelope.packageDigest, guardians);
  const next = finishEnvelope(
    publicBody({
      vaultId: envelope.vaultId,
      epoch,
      packageDigest: envelope.packageDigest,
      nonce: unb64(envelope.nonce),
      ciphertext: unb64(envelope.ciphertext),
      primaryWrap: primaryWrap(opened.dek, envelope.vaultId, epoch, envelope.packageDigest, recipient),
      recoverySalt: recovery.recoverySalt,
      wrappedDek: recovery.wrappedDek,
      wrappedShares: recovery.wrappedShares,
      padDigest: recovery.padDigest,
      beaconDigest: recovery.beaconDigest,
      witnessDigest: recovery.witnessDigest,
      registry,
      previousEnvelopeDigest: envelope.envelopeDigest,
      spentAuthorizations: [recoveryReceipt],
      recoveryReceipt,
      lineage,
    }),
    signing,
    recovery.pad,
    recovery.beacon,
    recovery.witness,
    opened.dek,
  );
  const verdict = verifyBundle({ envelope: next });
  if (!verdict.ok) return refuse(verdict.detail || "settled envelope did not verify");
  const publicPackNext = {
    ...publicPack,
    envelope: next,
    ceremony: "claimant-settlement",
    note: "New holder key. Same ciphertext and package digest. The dealer of this epoch is whoever opened the shares. Not DKG. Not Feldman VSS.",
  };
  if (/secretKey|dsaSk|slhSk|dekB64|padB64|beaconB64|witnessB64/.test(JSON.stringify(publicPackNext))) {
    return refuse("settlement refused to publish a secret");
  }
  const receipt = {
    ...recoveryReceipt,
    vaultId: envelope.vaultId,
    toEpoch: epoch,
    packageDigest: envelope.packageDigest,
    previousEnvelopeDigest: envelope.envelopeDigest,
    envelopeDigest: next.envelopeDigest,
    newHolderFingerprint: recipient.fingerprint,
    notDkg: true,
    notFeldmanVss: true,
  };
  return {
    ok: true,
    plaintext: opened.plaintext,
    publicPack: publicPackNext,
    ownerKey: {
      type: "qv-owner-primary@1",
      vaultId: envelope.vaultId,
      minEpoch: epoch,
      secretKeyB64: b64(primary.secretKey),
      warning: "New holder only. This key refuses an earlier epoch. A saved copy of the previous owner key still opens the old envelope.",
    },
    ownerSigning: exportOwnerSigning(signing),
    receipt,
    epochPad: {
      type: "qv-epoch-pad@1",
      vaultId: envelope.vaultId,
      epoch,
      padB64: b64(recovery.pad),
      note: "Not enough on its own. The beacon and the witness are also required.",
    },
    padShares: padShareFiles(envelope.vaultId, epoch, recovery.padShares),
    epochBeacon: beaconFile(envelope.vaultId, epoch, recovery.beacon),
    beaconShares: beaconShareFiles(envelope.vaultId, epoch, recovery.beaconShares),
    epochWitness: witnessFile(envelope.vaultId, epoch, recovery.witness),
    witnessShares: witnessShareFiles(envelope.vaultId, epoch, recovery.witnessShares),
    detail: "Settled. The file digest did not change. Old releases do not open this epoch. A saved pad and a saved beacon do not open an epoch without its witness. A person who saved all three still can.",
  };
}

/** @param {any} [receipt] @param {any} [publicPack] */
export function verifyRecoveryReceipt(receipt, publicPack) {
  if (!receipt || receipt.type !== RECOVERY_RECEIPT_TYPE) return refuse("not a recovery receipt");
  const envelope = publicPack?.envelope;
  if (!envelope) return refuse("pack missing");
  const verdict = verifyBundle({ envelope });
  if (!verdict.ok) return refuse(verdict.detail || "envelope signatures did not verify");
  const committed = envelope.recoveryReceipt;
  if (!committed || committed.spentNonce !== receipt.spentNonce || committed.claimantFingerprint !== receipt.claimantFingerprint) {
    return refuse("receipt is not the one signed into this envelope");
  }
  if (envelope.epoch !== receipt.toEpoch || envelope.packageDigest !== receipt.packageDigest) {
    return refuse("receipt does not match this epoch or digest");
  }
  if (envelope.previousEnvelopeDigest !== receipt.previousEnvelopeDigest) {
    return refuse("receipt does not point at the previous envelope");
  }
  return { ok: true, detail: "receipt matches the signed envelope. It does not burn an epoch pad the holder already saved." };
}

export function createClaimant() {
  const keys = ml_kem768.keygen();
  return {
    publicCard: { type: "qv-claimant-public@1", publicKeyB64: b64(keys.publicKey), fingerprint: claimantFingerprint(keys.publicKey) },
    secretKeyB64: b64(keys.secretKey),
  };
}

export async function rehearseSeparated(plaintext = "synthetic-separated-canary") {
  const made = [1, 2, 3].map((index) => createGuardianIdentity(index));
  if (made.some((item) => item.ok !== true)) {
    return { steps: [{ id: "separated-keygen", expected: "ok", actual: "identity failed", ok: false, network: false }], provenIndependentDevices: false, ceremony: "SEPARATE_KEYGEN_CALLS_ONE_PROCESS", tenant: REHEARSAL_TENANT, paidPilot: false, gates: [] };
  }
  const cards = made.map((item) => item.publicCard);
  const cardLeak = /secretKey/.test(JSON.stringify(cards));
  const owner = await createOwnerPack(plaintext, cards);
  if (!owner.ok) {
    return {
      steps: [{ id: "separated-pack-clean", expected: "clean", actual: owner.detail, ok: false, network: false }],
      provenIndependentDevices: false,
      ceremony: "SEPARATE_KEYGEN_CALLS_ONE_PROCESS",
      tenant: REHEARSAL_TENANT,
      paidPilot: false,
      gates: [{ id: "separated-keygen", result: "FAIL", evidence: owner.detail }],
    };
  }
  const packLeak = /secretKey|primarySk|dekB64|dsaSk|slhSk|ownerSigning/.test(JSON.stringify(owner.publicPack));
  const claimant = createClaimant();
  const claimantPk = unb64(claimant.publicCard.publicKeyB64);
  const claimantSk = unb64(claimant.secretKeyB64);
  const auth = authorizeFromOwner(owner.ownerSigning, owner.publicPack, claimantPk);
  const one = releaseFromIdentity(made[0].identity, owner.publicPack, claimantPk, auth.auth);
  const alone = await claimantOpenFromPack(owner.publicPack, [one], claimantSk);
  const second = releaseFromIdentity(made[1].identity, owner.publicPack, claimantPk, auth.auth);
  const opened = await claimantOpenFromPack(owner.publicPack, [one, second], claimantSk);
  const other = ml_kem768.keygen();
  const otherAuth = authorizeFromOwner(owner.ownerSigning, owner.publicPack, other.publicKey);
  const left = releaseFromIdentity(made[0].identity, owner.publicPack, other.publicKey, otherAuth.auth);
  const right = releaseFromIdentity(made[2].identity, owner.publicPack, other.publicKey, otherAuth.auth);
  const pair13 = await claimantOpenFromPack(owner.publicPack, [left, right], other.secretKey);
  const primary = openPackWithOwnerKey(owner.publicPack, owner.ownerKey);
  const steps = [
    { id: "separated-cards-clean", expected: "clean", actual: cardLeak ? "leaked" : "clean", ok: cardLeak === false, network: false },
    { id: "separated-pack-clean", expected: "clean", actual: packLeak ? "leaked" : "clean", ok: packLeak === false, network: false },
    { id: "separated-primary-open", expected: "open", actual: primary.ok ? "open" : primary.detail, ok: primary.ok === true, network: false },
    { id: "separated-one-share", expected: "fail", actual: alone.ok ? "opened" : "fail", ok: alone.ok === false, network: false },
    { id: "separated-pair-1-2", expected: "open", actual: opened.ok ? "open" : opened.detail, ok: opened.ok === true && opened.plaintext === plaintext, network: false },
    { id: "separated-pair-1-3", expected: "open", actual: pair13.ok ? "open" : pair13.detail, ok: pair13.ok === true, network: false },
  ];
  const passed = steps.every((step) => step.ok);
  return {
    steps,
    provenIndependentDevices: false,
    ceremony: "SEPARATE_KEYGEN_CALLS_ONE_PROCESS",
    tenant: REHEARSAL_TENANT,
    paidPilot: false,
    gates: [
      { id: "separated-keygen", result: passed ? "PASS" : "FAIL", evidence: "each guardian key was generated first; the owner received only public cards" },
      { id: "multi-device-ceremony", result: "UNKNOWN", evidence: "one process created the three keys. Three separately controlled devices are not recorded." },
      { id: "real-world-validation", result: "UNKNOWN", evidence: "rehearsal tenant only; not a customer and not a paid pilot" },
    ],
  };
}

export async function rehearseFileExchange(plaintext = "file-exchange-canary") {
  /** @type {Record<string | number, any>} */
  const devices = {
    1: createGuardianIdentity(1),
    2: createGuardianIdentity(2),
    3: createGuardianIdentity(3),
  };
  if ([1, 2, 3].some((index) => devices[index].ok !== true)) {
    return fileExchangeFail("identity failed");
  }
  let wireCards;
  /** @type {any} */
  let wirePack;
  let wireClaimant;
  try {
    wireCards = [1, 2, 3].map((index) => publicHandoff(devices[index].publicCard));
  } catch (/** @type {any} */ error) {
    return fileExchangeFail(error.message);
  }
  const owner = await createOwnerPack(plaintext, wireCards);
  if (!owner.ok) return fileExchangeFail(owner.detail);
  try {
    wirePack = publicHandoff(owner.publicPack);
    const claimantDevice = createClaimant();
    wireClaimant = publicHandoff(claimantDevice.publicCard);
    const claimantPk = unb64(wireClaimant.publicKeyB64);
    const claimantSk = unb64(claimantDevice.secretKeyB64);
    const auth = authorizeFromOwner(owner.ownerSigning, owner.publicPack, claimantPk);
    const wireAuth = publicHandoff(auth.auth);
    const pad = owner.epochPad;
    const beacon = owner.epochBeacon;
    const witness = owner.epochWitness;
    const pair12 = [1, 2].map((index) => publicHandoff(releaseFromIdentity(devices[index].identity, wirePack, claimantPk, wireAuth)));
    const bare = await claimantOpenFromPack(wirePack, pair12, claimantSk);
    const padOnly = await claimantOpenFromPack(wirePack, pair12, claimantSk, undefined, pad);
    const both = await claimantOpenFromPack(wirePack, pair12, claimantSk, undefined, pad, beacon);
    const alone = await claimantOpenFromPack(wirePack, [pair12[0]], claimantSk, undefined, pad, beacon, witness);
    const opened = await claimantOpenFromPack(wirePack, pair12, claimantSk, undefined, pad, beacon, witness);
    const other = createClaimant();
    const otherPk = unb64(other.publicCard.publicKeyB64);
    const otherAuth = publicHandoff(authorizeFromOwner(owner.ownerSigning, owner.publicPack, otherPk).auth);
    const pair23 = [2, 3].map((index) => publicHandoff(releaseFromIdentity(devices[index].identity, wirePack, otherPk, otherAuth)));
    const opened23 = await claimantOpenFromPack(wirePack, pair23, unb64(other.secretKeyB64), undefined, pad, beacon, witness);
    const primary = openPackWithOwnerKey(wirePack, owner.ownerKey);
    const ownerKeyOnWire = JSON.stringify(wirePack).includes(owner.ownerKey.secretKeyB64);
    const signingOnWire = JSON.stringify(wirePack).includes(owner.ownerSigning.dsaSkB64);
    const steps = [
      { id: "handoff-cards-public", expected: "public", actual: "public", ok: true, network: false },
      { id: "handoff-owner-key-stays", expected: "local", actual: ownerKeyOnWire ? "on-wire" : "local", ok: ownerKeyOnWire === false, network: false },
      { id: "handoff-signing-key-stays", expected: "local", actual: signingOnWire ? "on-wire" : "local", ok: signingOnWire === false, network: false },
      { id: "handoff-primary-open", expected: "open", actual: primary.ok ? "open" : primary.detail, ok: primary.ok === true, network: false },
      { id: "handoff-pad-required", expected: "fail", actual: bare.ok ? "opened" : bare.detail, ok: bare.ok === false && bare.detail === "epoch pad missing or wrong", network: false },
      { id: "handoff-beacon-required", expected: "fail", actual: padOnly.ok ? "opened" : padOnly.detail, ok: padOnly.ok === false && padOnly.detail === "epoch beacon missing or wrong", network: false },
      { id: "handoff-witness-required", expected: "fail", actual: both.ok ? "opened" : both.detail, ok: both.ok === false && both.detail === "epoch witness missing or wrong", network: false },
      { id: "handoff-one-release", expected: "fail", actual: alone.ok ? "opened" : "fail", ok: alone.ok === false, network: false },
      { id: "handoff-pair-1-2", expected: "open", actual: opened.ok ? "open" : opened.detail, ok: opened.ok === true && opened.plaintext === plaintext, network: false },
      { id: "handoff-pair-2-3", expected: "open", actual: opened23.ok ? "open" : opened23.detail, ok: opened23.ok === true && opened23.plaintext === plaintext, network: false },
    ];
    const passed = steps.every((step) => step.ok);
    return {
      steps,
      provenIndependentDevices: false,
      ceremony: "SERIALIZED_HANDOFF_ONE_PROCESS",
      tenant: REHEARSAL_TENANT,
      paidPilot: false,
      gates: [
        {
          id: "file-exchange-handoff",
          result: passed ? "PASS" : "FAIL",
          evidence: "public cards, the public pack, and releases crossed as JSON. Guardian secrets and the owner key stayed on the object that created them.",
        },
        {
          id: "multi-device-ceremony",
          result: "UNKNOWN",
          evidence: "the handoff was serialized inside one process. Three separately controlled devices have not been witnessed.",
        },
      ],
    };
  } catch (/** @type {any} */ error) {
    return fileExchangeFail(error.message);
  }
}

/** @param {any} [value] */
function publicHandoff(value) {
  const text = JSON.stringify(value);
  if (/secretKey|secretKeyB64|primarySk|dekB64|ownerKey|dsaSk|slhSk|ownerSigning|padB64|beaconB64|witnessB64|shareB64/.test(text)) throw new Error("a secret crossed the handoff");
  return JSON.parse(text);
}

/** @param {any} [detail] */
function fileExchangeFail(detail) {
  return {
    steps: [{ id: "file-exchange-handoff", expected: "pass", actual: detail, ok: false, network: false }],
    provenIndependentDevices: false,
    ceremony: "SERIALIZED_HANDOFF_ONE_PROCESS",
    tenant: REHEARSAL_TENANT,
    paidPilot: false,
    gates: [
      { id: "file-exchange-handoff", result: "FAIL", evidence: detail },
      { id: "multi-device-ceremony", result: "UNKNOWN", evidence: "handoff did not complete; devices were not witnessed" },
    ],
  };
}

/** @param {any} [envelope] @param {any} [primarySk] */
function unwrapPrimary(envelope, primarySk) {
  const wrap = envelope.primaryWrap;
  const shared = ml_kem768.decapsulate(unb64(wrap.kemCiphertext), primarySk);
  const kek = derive(shared, unb64(wrap.salt), [envelope.vaultId, String(envelope.epoch), envelope.packageDigest, wrap.recipientFingerprint, "primary", "AES-KW"]);
  return unwrapKey(kek, unb64(wrap.wrappedDek));
}

/** @param {any} [envelope] */
function guardiansFromEnvelope(envelope) {
  return envelope.shares.map(/** @param {any} [share] */ (share) => {
    const record = (envelope.registry || []).find(/** @param {any} [item] */ (item) => item.keyId === share.guardianId);
    if (!record) throw new Error("guardian public key missing");
    const publicKey = unb64(record.publicKey);
    return {
      id: share.guardianId,
      index: share.index,
      publicKey,
      fingerprint: fingerprint(publicKey),
      state: share.state || "ACTIVE",
    };
  }).sort(/** @param {any} [a] @param {any} [b] */ (a, b) => a.index - b.index);
}

/** @param {any} [envelope] */
function recipientFromEnvelope(envelope) {
  const id = envelope.primaryWrap?.recipientId;
  const record = (envelope.registry || []).find(/** @param {any} [item] */ (item) => item.keyId === id && item.state === "ACTIVE");
  if (!record) throw new Error("active owner public key missing");
  const publicKey = unb64(record.publicKey);
  const fp = fingerprint(publicKey);
  if (fp !== envelope.primaryWrap.recipientFingerprint) throw new Error("owner fingerprint does not match the primary wrap");
  return { id, publicKey, fingerprint: fp };
}

/** @param {any} [session] @param {any} [index] */
export async function revokeAndReshare(session, index) {
  const n = Number(index);
  if (![1, 2, 3].includes(n)) return refuse("guardian index must be 1, 2, or 3");
  const before = session.ciphertext.slice();
  const beforeDigest = session.packageDigest;
  const previous = currentEnvelope(session);
  const old = session.guardians.find(/** @param {any} [item] */ (item) => item.index === n);
  if (!old) return refuse("guardian missing");
  const keys = ml_kem768.keygen();
  const epoch = session.epoch + 1;
  const replacement = {
    id: `guardian-${n}-e${epoch}`,
    index: n,
    publicKey: keys.publicKey,
    secretKey: keys.secretKey,
    fingerprint: fingerprint(keys.publicKey),
    state: "ACTIVE",
  };
  const guardians = session.guardians.map(/** @param {any} [item] */ (item) => (item.index === n ? replacement : item));
  const registry = session.registry.map(/** @param {any} [item] */ (item) => (item.keyId === old.id ? { ...item, keyId: `${item.keyId}-revoked-e${session.epoch}`, state: "REVOKED" } : item));
  registry.push(registryEntry(replacement.id, "ML-KEM-768", replacement.publicKey, "ACTIVE"));
  const recipient = { id: previous.primaryWrap.recipientId, publicKey: session.primaryPk, fingerprint: fingerprint(session.primaryPk) };
  const recovery = await recoveryMaterial(session.dek, session.vaultId, epoch, session.packageDigest, guardians);
  const envelope = finishEnvelope(
    publicBody({
      vaultId: session.vaultId,
      epoch,
      packageDigest: session.packageDigest,
      nonce: session.nonce,
      ciphertext: session.ciphertext,
      primaryWrap: primaryWrap(session.dek, session.vaultId, epoch, session.packageDigest, recipient),
      recoverySalt: recovery.recoverySalt,
      wrappedDek: recovery.wrappedDek,
      wrappedShares: recovery.wrappedShares,
      padDigest: recovery.padDigest,
      beaconDigest: recovery.beaconDigest,
      witnessDigest: recovery.witnessDigest,
      registry,
      previousEnvelopeDigest: previous.envelopeDigest,
    }),
    session.signing,
    recovery.pad,
    recovery.beacon,
    recovery.witness,
    session.dek,
  );
  session.epoch = epoch;
  session.epochPad = recovery.pad;
  session.epochBeacon = recovery.beacon;
  session.epochWitness = recovery.witness;
  session.guardians = guardians;
  session.registry = registry;
  session.envelopes.push(envelope);
  const unchanged = bytesToHex(before) === bytesToHex(session.ciphertext) && session.packageDigest === beforeDigest;
  return {
    ok: unchanged,
    label: "OWNER_DEALT_RESHARE",
    notDkg: true,
    notFeldmanVss: true,
    revokedIndex: n,
    retiredFingerprint: old.fingerprint,
    detail: "Owner dealt a new recovery root at the next epoch. Not DKG. Not Feldman VSS. Old shares do not open the new wrap.",
  };
}

/** @param {any} [publicPack] @param {any} [ownerKey] @param {any} [ownerSigning] @param {any} [replacementCard] */
export async function revokeGuardianAndReshare(publicPack, ownerKey, ownerSigning, replacementCard) {
  if (!publicPack?.envelope || !ownerKey?.secretKeyB64) return refuse("pack or owner key missing");
  const prior = verifyBundle({ envelope: publicPack.envelope });
  if (!prior.ok) return refuse(prior.detail || "envelope signatures did not verify");
  let replacement;
  try {
    replacement = cardToGuardian(replacementCard);
  } catch (/** @type {any} */ error) {
    return refuse(error.message);
  }
  const envelope = publicPack.envelope;
  let dek;
  try {
    dek = unwrapPrimary(envelope, unb64(ownerKey.secretKeyB64));
    const plain = openFile(dek, unb64(envelope.nonce), unb64(envelope.ciphertext));
    if (publicPack.plaintextCommitment && commitmentOf(plain) !== publicPack.plaintextCommitment) {
      return refuse("plaintext commitment did not match");
    }
  } catch {
    return refuse("owner could not open the file; reshare refused");
  }
  let current;
  let recipient;
  let signing;
  try {
    current = guardiansFromEnvelope(envelope);
    recipient = recipientFromEnvelope(envelope);
    signing = materializeSigning(ownerSigning);
  } catch (/** @type {any} */ error) {
    return refuse(error.message);
  }
  const old = current.find(/** @param {any} [item] */ (item) => item.index === replacement.index);
  if (!old) return refuse("replacement card does not match a guardian index");
  const epoch = envelope.epoch + 1;
  const guardians = current.map(/** @param {any} [item] */ (item) => (item.index === replacement.index ? { ...replacement, state: "ACTIVE" } : item)).sort(/** @param {any} [a] @param {any} [b] */ (a, b) => a.index - b.index);
  const registry = (envelope.registry || []).map(/** @param {any} [item] */ (item) => (item.keyId === old.id ? { ...item, keyId: `${item.keyId}-revoked-e${envelope.epoch}`, state: "REVOKED" } : item));
  registry.push(registryEntry(replacement.id, "ML-KEM-768", replacement.publicKey, "ACTIVE"));
  const recovery = await recoveryMaterial(dek, envelope.vaultId, epoch, envelope.packageDigest, guardians);
  const next = finishEnvelope(
    publicBody({
      vaultId: envelope.vaultId,
      epoch,
      packageDigest: envelope.packageDigest,
      nonce: unb64(envelope.nonce),
      ciphertext: unb64(envelope.ciphertext),
      primaryWrap: primaryWrap(dek, envelope.vaultId, epoch, envelope.packageDigest, recipient),
      recoverySalt: recovery.recoverySalt,
      wrappedDek: recovery.wrappedDek,
      wrappedShares: recovery.wrappedShares,
      padDigest: recovery.padDigest,
      beaconDigest: recovery.beaconDigest,
      witnessDigest: recovery.witnessDigest,
      registry,
      previousEnvelopeDigest: envelope.envelopeDigest,
    }),
    signing,
    recovery.pad,
    recovery.beacon,
    recovery.witness,
    dek,
  );
  const verdict = verifyBundle({ envelope: next });
  if (!verdict.ok) return refuse(verdict.detail || "reshared envelope did not verify");
  const publicPackNext = {
    ...publicPack,
    envelope: next,
    ceremony: "owner-dealt-reshare",
    note: "Owner dealt a new recovery root. Same ciphertext and package digest. Not DKG. Not Feldman VSS. Old releases are for the previous epoch.",
  };
  if (/secretKey|dsaSk|slhSk|dekB64|padB64|beaconB64|witnessB64/.test(JSON.stringify(publicPackNext))) {
    return refuse("reshare refused to publish a secret");
  }
  return {
    ok: true,
    label: "OWNER_DEALT_RESHARE",
    notDkg: true,
    notFeldmanVss: true,
    revokedIndex: replacement.index,
    epoch,
    publicPack: publicPackNext,
    epochPad: {
      type: "qv-epoch-pad@1",
      vaultId: envelope.vaultId,
      epoch,
      padB64: b64(recovery.pad),
      note: "Not enough on its own. The beacon and the witness are also required.",
    },
    padShares: padShareFiles(envelope.vaultId, epoch, recovery.padShares),
    epochBeacon: beaconFile(envelope.vaultId, epoch, recovery.beacon),
    beaconShares: beaconShareFiles(envelope.vaultId, epoch, recovery.beaconShares),
    epochWitness: witnessFile(envelope.vaultId, epoch, recovery.witness),
    witnessShares: witnessShareFiles(envelope.vaultId, epoch, recovery.witnessShares),
    detail: "Owner dealt a new 2-of-3 root at the next epoch. The file digest did not change. Releases from the previous epoch do not open. A saved pad and a saved beacon do not open this epoch without its witness.",
  };
}

export function legacyLostKey() {
  return {
    ok: false,
    recoverable: false,
    detail: "If the original key is lost and no recovery wrap was created while the file could still be opened, a new sidecar cannot recover it. An anchor does not restore key material.",
  };
}

export async function rehearse(plaintext = "synthetic-canary-qvitrn") {
  const session = await createSession(plaintext);
  const steps = [];
  const primary = openWithPrimary(session);
  steps.push({ id: "primary-open", expected: "open", actual: primary.ok ? "open" : primary.detail, ok: primary.ok, network: false });
  const claimant = ml_kem768.keygen();
  const claimantAuth = authorizeClaimant(session.signing, currentEnvelope(session), claimant.publicKey);
  const one = releaseShare(session, 1, claimant.publicKey, claimantAuth.auth);
  const alone = await recoverWithReleases(session, [one], claimant.secretKey);
  steps.push({ id: "one-share", expected: "fail", actual: alone.ok ? "opened" : "fail", ok: alone.ok === false, network: false });
  const attacker = ml_kem768.keygen();
  const substituted = releaseShare(session, 2, attacker.publicKey, claimantAuth.auth);
  steps.push({ id: "substituted-claimant", expected: "fail", actual: substituted.ok ? "released" : "fail", ok: substituted.ok === false, network: false });
  const naked = releaseShare(session, 1, claimant.publicKey);
  steps.push({ id: "missing-auth", expected: "fail", actual: naked.ok ? "released" : "fail", ok: naked.ok === false, network: false });
  const pairs = [
    [1, 2],
    [1, 3],
    [2, 3],
  ];
  for (const [a, b] of pairs) {
    const keys = ml_kem768.keygen();
    const auth = authorizeClaimant(session.signing, currentEnvelope(session), keys.publicKey);
    const left = releaseShare(session, a, keys.publicKey, auth.auth);
    const right = releaseShare(session, b, keys.publicKey, auth.auth);
    const opened = await recoverWithReleases(session, [left, right], keys.secretKey);
    steps.push({ id: `pair-${a}-${b}`, expected: "open", actual: opened.ok ? "open" : opened.detail, ok: opened.ok === true, network: false });
  }
  const bound = ml_kem768.keygen();
  const boundAuth = authorizeClaimant(session.signing, currentEnvelope(session), bound.publicKey);
  const boundLeft = releaseShare(session, 1, bound.publicKey, boundAuth.auth);
  const boundRight = releaseShare(session, 2, bound.publicKey, boundAuth.auth);
  const boundOpen = await recoverWithReleases(session, [boundLeft, boundRight], bound.secretKey);
  const digestBefore = session.packageDigest;
  const retired = session.guardians.find((item) => item.index === 3);
  if (!retired) throw new Error("guardian 3 missing");
  const retiredCopy = { ...retired, secretKey: retired.secretKey.slice(), state: "ACTIVE" };
  const reshared = await revokeAndReshare(session, 3);
  const staleBound = await recoverWithReleases(session, [boundLeft, boundRight], bound.secretKey);
  const nextAuth = authorizeClaimant(session.signing, currentEnvelope(session), bound.publicKey);
  const nextLeft = releaseShare(session, 1, bound.publicKey, nextAuth.auth);
  const nextRight = releaseShare(session, 2, bound.publicKey, nextAuth.auth);
  const nextOpen = await recoverWithReleases(session, [nextLeft, nextRight], bound.secretKey);
  const retiredRelease = releaseShare({
    guardians: [retiredCopy],
    envelopes: [currentEnvelope(session)],
    spentAuth: new Set(),
  }, 3, bound.publicKey, nextAuth.auth);
  const primaryAfterReshare = openWithPrimary(session);
  steps.push({
    id: "reshare-old-release-fails",
    expected: "fail",
    actual: staleBound.ok ? "opened" : "fail",
    ok: boundOpen.ok === true && reshared.ok === true && reshared.notDkg === true && reshared.notFeldmanVss === true && staleBound.ok === false && retiredRelease.ok === false && primaryAfterReshare.ok === true && session.packageDigest === digestBefore,
    network: false,
  });
  steps.push({ id: "reshare-new-pair", expected: "open", actual: nextOpen.ok ? "open" : nextOpen.detail, ok: nextOpen.ok === true && nextOpen.plaintext === plaintext, network: false });
  const rotated = await rotateRecipient(session);
  steps.push({ id: "rotation-ciphertext-unchanged", expected: "unchanged", actual: rotated.ciphertextUnchanged ? "unchanged" : "changed", ok: rotated.ciphertextUnchanged === true, network: false });
  const afterRotate = openWithPrimary(session);
  steps.push({ id: "rotated-primary-open", expected: "open", actual: afterRotate.ok ? "open" : afterRotate.detail, ok: afterRotate.ok, network: false });
  const broken = await compromise(session);
  steps.push({ id: "compromise-new-dek", expected: "new-digest", actual: broken.newDigest === broken.oldDigest ? "same" : "new-digest", ok: broken.ok === true, network: false });
  const lost = legacyLostKey();
  steps.push({ id: "legacy-without-wrap", expected: "impossible", actual: lost.recoverable ? "claimed" : "impossible", ok: lost.recoverable === false, network: false });
  const bundle = toPublicBundle(session);
  const verified = verifyBundle(bundle);
  steps.push({ id: "offline-bundle", expected: "verify", actual: verified.ok ? "verify" : verified.detail, ok: verified.ok === true && verified.assurance === "self-consistent only", network: false });
  const pinnedCheck = verifyBundle(bundle, session.trust);
  steps.push({ id: "offline-bundle-pinned", expected: "pinned", actual: pinnedCheck.ok ? pinnedCheck.assurance : pinnedCheck.detail, ok: pinnedCheck.ok === true && pinnedCheck.assurance === "pinned", network: false });
  const swapped = resignWithOwnKeys(bundle.envelope);
  const swapSelf = verifyBundle({ envelope: swapped });
  const swapPinned = verifyBundle({ envelope: swapped }, session.trust);
  steps.push({ id: "carried-key-swap-refused", expected: "fail", actual: swapPinned.ok ? "verified" : swapPinned.detail, ok: swapSelf.ok === true && swapSelf.assurance === "self-consistent only" && swapPinned.ok === false, network: false });
  const gates = [
    { id: "artifact-integrity", result: verified.ok && pinnedCheck.assurance === "pinned" && swapPinned.ok === false ? "PASS" : "FAIL", evidence: "verifyBundle with the signer pinned in a trust root the file does not carry; a re-signed copy with swapped carried keys is refused" },
    { id: "key-continuity", result: steps.filter((step) => ["primary-open", "one-share", "pair-1-2", "pair-1-3", "pair-2-3", "substituted-claimant", "missing-auth"].includes(step.id)).every((step) => step.ok) ? "PASS" : "FAIL", evidence: "rehearse pairs; a release without authorization fails; an authorization does not wrap a different claimant key" },
    { id: "owner-dealt-reshare", result: steps.filter((step) => ["reshare-old-release-fails", "reshare-new-pair"].includes(step.id)).every((step) => step.ok) ? "PASS" : "FAIL", evidence: "owner dealt a new recovery root at the next epoch. Old releases fail. Not DKG. Not Feldman VSS." },
    { id: "rotation", result: rotated.ciphertextUnchanged && broken.ok ? "PASS" : "FAIL", evidence: "rotateRecipient + compromise" },
    { id: "evidence-availability", result: bundle.envelope.externalProof === "unavailable" && verified.ok ? "PASS" : "FAIL", evidence: "bundle carries ciphertext; mirror bytes are not assumed" },
    { id: "real-world-validation", result: "UNKNOWN", evidence: "no buyer, no paid pilot, no independent review" },
  ];
  return { session, steps, gates, bundle, verified, liveProvider: false, network: false };
}

/** Attack helper: re-sign an envelope with fresh keys and swap them into the carried registry. * @param {any} [envelope]
 */
export function resignWithOwnKeys(envelope) {
  const { signatures, envelopeDigest, supersedes, compromise: note, ...body } = envelope;
  const dsa = ml_dsa65.keygen();
  const slh = slh_dsa_sha2_128f.keygen();
  const signing = { dsaId: signatures.mlDsa65.keyId, dsaPk: dsa.publicKey, dsaSk: dsa.secretKey, slhId: signatures.slhDsa.keyId, slhPk: slh.publicKey, slhSk: slh.secretKey };
  const registry = body.registry.map(/** @param {any} [item] */ (item) => (item.keyId === signing.dsaId ? registryEntry(signing.dsaId, DSA_ID, dsa.publicKey, item.state) : item.keyId === signing.slhId ? registryEntry(signing.slhId, SLH_ID, slh.publicKey, item.state) : item));
  const next = { ...body, registry, anchor: { ...body.anchor, digest: null } };
  const digest = digestBytes(utf8(canonical(next)));
  const signed = { ...next, anchor: { ...next.anchor, digest } };
  return { ...signed, signatures: signBody(signed, signing), envelopeDigest: digestBytes(utf8(canonical(signed))) };
}

/** @param {any} [release] */
export function corruptShare(release) {
  const bytes = unb64(release.wrappedShare);
  bytes[0] ^= 0xff;
  return { ...release, wrappedShare: b64(bytes) };
}

export { hexToBytes };
