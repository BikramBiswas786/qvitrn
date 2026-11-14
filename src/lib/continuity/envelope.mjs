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

export const ENVELOPE_TYPE = "qv-key-continuity@1";
export const SLH_ID = "SLH-DSA-SHA2-128f";
export const DSA_ID = "ML-DSA-65";
const ALLOWED_SIGNATURES = [DSA_ID, SLH_ID];

/** @typedef {any} Obj Synthetic session, pack, release, kit or card object: an untyped JSON shape checked at runtime. */

const te = new TextEncoder();

/**
 * @param {number} n
 */
function random(n) {
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out;
}

/**
 * @param {Uint8Array} bytes
 */
function b64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

/**
 * @param {string} text
 */
function unb64(text) {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/**
 * @param {string} value
 */
function utf8(value) {
  return te.encode(value);
}

/**
 * @param {Uint8Array} bytes
 */
function hex(bytes) {
  return bytesToHex(bytes);
}

/**
 * @param {string | Uint8Array} value
 */
function digestBytes(value) {
  const bytes = typeof value === "string" ? utf8(value) : value;
  return `sha384:${hex(sha384(bytes))}`;
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function canonical(value) {
  if (value === null) return "null";
  if (typeof value === "string") {
    for (const char of value) {
      const code = /** @type {number} */ (char.codePointAt(0));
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
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(/** @type {Record<string, unknown>} */ (value)[key])}`).join(",")}}`;
  }
  throw new Error("unsupported value");
}

/**
 * @param {string} text
 */
export function assertNoDuplicateKeys(text) {
  let i = 0;
  /** @type {(Set<string> | null)[]} */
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

/**
 * @param {Uint8Array} publicKey
 */
function fingerprint(publicKey) {
  return `sha384:${hex(sha384(publicKey)).slice(0, 32)}`;
}

/**
 * @param {string[]} parts
 */
function infoFor(parts) {
  return utf8(["qv-key-continuity@1", ...parts].join("|"));
}

/**
 * @param {Uint8Array} kek
 * @param {Uint8Array} plaintext
 */
function wrapKey(kek, plaintext) {
  return aeskw(kek).encrypt(plaintext);
}

/**
 * @param {Uint8Array} kek
 * @param {Uint8Array} ciphertext
 */
function unwrapKey(kek, ciphertext) {
  return aeskw(kek).decrypt(ciphertext);
}

/**
 * @param {Uint8Array} kek
 * @param {Uint8Array} share
 */
function wrapShare(kek, share) {
  return aeskwp(kek).encrypt(share);
}

/**
 * @param {Uint8Array} kek
 * @param {Uint8Array} ciphertext
 */
function unwrapShare(kek, ciphertext) {
  return aeskwp(kek).decrypt(ciphertext);
}

/**
 * @param {Uint8Array} ikm
 * @param {Uint8Array} salt
 * @param {string[]} parts
 */
function derive(ikm, salt, parts) {
  return hkdf(sha384, ikm, salt, infoFor(parts), 32);
}

/**
 * @param {Uint8Array} dek
 * @param {string} plaintext
 */
function sealFile(dek, plaintext) {
  const nonce = random(12);
  const ciphertext = gcm(dek, nonce).encrypt(utf8(plaintext));
  const packageDigest = digestBytes(canonical({ ciphertext: b64(ciphertext), nonce: b64(nonce) }));
  return { nonce, ciphertext, packageDigest };
}

/**
 * @param {Uint8Array} dek
 * @param {Uint8Array} nonce
 * @param {Uint8Array} ciphertext
 */
function openFile(dek, nonce, ciphertext) {
  const plain = gcm(dek, nonce).decrypt(ciphertext);
  return new TextDecoder().decode(plain);
}

/**
 * @param {string} plaintext
 */
function commitmentOf(plaintext) {
  return digestBytes(utf8(plaintext));
}

/**
 * @param {Obj} body
 * @param {Obj} signing
 */
function signBody(body, signing) {
  const bytes = utf8(canonical(body));
  return {
    label: "SIMULATED_DUAL_SIGNATURE",
    message: "Both signatures are over these canonical bytes. They were produced in one process, not two devices.",
    mlDsa65: { algorithm: DSA_ID, keyId: signing.dsaId, publicKey: b64(signing.dsaPk), value: b64(ml_dsa65.sign(bytes, signing.dsaSk)) },
    slhDsa: { algorithm: SLH_ID, keyId: signing.slhId, publicKey: b64(signing.slhPk), value: b64(slh_dsa_sha2_128f.sign(bytes, signing.slhSk)) },
  };
}

/**
 * @param {Obj} body
 * @param {Obj} signatures
 * @param {Obj[]} registry
 */
function verifySignatures(body, signatures, registry) {
  if (!signatures?.mlDsa65 || !signatures?.slhDsa) return { ok: false, detail: "both signatures are required" };
  if (!ALLOWED_SIGNATURES.includes(signatures.mlDsa65.algorithm) || signatures.mlDsa65.algorithm !== DSA_ID) {
    return { ok: false, detail: "unknown or downgraded ML-DSA algorithm" };
  }
  if (signatures.slhDsa.algorithm !== SLH_ID) return { ok: false, detail: "unknown or downgraded SLH-DSA algorithm" };
  const dsaKey = registry.find((item) => item.keyId === signatures.mlDsa65.keyId);
  const slhKey = registry.find((item) => item.keyId === signatures.slhDsa.keyId);
  if (!dsaKey || !slhKey) return { ok: false, detail: "signing key is not in the registry" };
  if (dsaKey.state === "COMPROMISED" || slhKey.state === "COMPROMISED") return { ok: false, detail: "signing key is compromised" };
  let bytes;
  try {
    bytes = utf8(canonical(body));
  } catch (error) {
    return { ok: false, detail: /** @type {Error} */ (error).message };
  }
  const dsaOk = ml_dsa65.verify(unb64(signatures.mlDsa65.value), bytes, unb64(dsaKey.publicKey));
  const slhOk = slh_dsa_sha2_128f.verify(unb64(signatures.slhDsa.value), bytes, unb64(slhKey.publicKey));
  if (!dsaOk || !slhOk) return { ok: false, detail: "a signature did not verify" };
  return { ok: true };
}

/**
 * @param {string} keyId
 * @param {string} algorithm
 * @param {Uint8Array} publicKey
 * @param {string} state
 */
function registryEntry(keyId, algorithm, publicKey, state) {
  return { keyId, algorithm, publicKey: b64(publicKey), state, fingerprint: fingerprint(publicKey) };
}

/**
 * @param {Uint8Array} dek
 * @param {string} vaultId
 * @param {number} epoch
 * @param {string} packageDigest
 * @param {Obj[]} guardians
 */
async function recoveryMaterial(dek, vaultId, epoch, packageDigest, guardians) {
  const root = random(32);
  const shares = await split(root, 3, 2);
  const recoverySalt = random(32);
  const recoveryKek = derive(root, recoverySalt, [vaultId, String(epoch), packageDigest, "recovery-root", "AES-KW"]);
  const wrappedDek = wrapKey(recoveryKek, dek);
  const wrappedShares = guardians.map((guardian, index) => {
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
  return { root, recoverySalt, wrappedDek, wrappedShares };
}

/**
 * @param {Uint8Array} dek
 * @param {string} vaultId
 * @param {number} epoch
 * @param {string} packageDigest
 * @param {Obj} recipient
 */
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

/**
 * @param {Obj} input
 */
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
    primaryWrap: input.primaryWrap,
    recoveryWrap: {
      algorithm: "AES-KW",
      salt: b64(input.recoverySalt),
      wrappedDek: b64(input.wrappedDek),
    },
    shares: input.wrappedShares,
    registry: input.registry,
    previousEnvelopeDigest: input.previousEnvelopeDigest,
    anchor: {
      mode: "local-synthetic",
      digest: null,
      note: "A hash anchor does not store the file, the DEK, or the shares.",
    },
    externalProof: "unavailable",
    limits: [
      "synthetic file only",
      "one-process dual signature, not two devices",
      "not an independent audit",
      "not a customer or a paid pilot",
      "vault@2 bytes are not modified",
    ],
  };
}

/**
 * @param {Obj} body
 * @param {Obj} signing
 */
function finishEnvelope(body, signing) {
  const digest = digestBytes(utf8(canonical(body)));
  const signed = { ...body, anchor: { ...body.anchor, digest } };
  const signatures = signBody(signed, signing);
  return { ...signed, signatures, envelopeDigest: digestBytes(utf8(canonical(signed))) };
}

/**
 * @param {string} [plaintext]
 * @returns {Promise<Obj>}
 */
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
      registry,
      previousEnvelopeDigest: null,
    }),
    signing,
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
    registry,
    envelopes: [envelope],
    primaryDisabled: false,
  };
}

/**
 * @param {Obj} session
 * @returns {Obj}
 */
export function currentEnvelope(session) {
  return session.envelopes[session.envelopes.length - 1];
}

/**
 * @param {Obj} session
 * @returns {Obj}
 */
export function openWithPrimary(session) {
  if (session.primaryDisabled) return { ok: false, detail: "primary test key is disabled" };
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
    return { ok: false, detail: "primary open failed" };
  }
}

/**
 * @param {Obj} session
 * @param {number} index
 */
function guardianByIndex(session, index) {
  return session.guardians.find((/** @type {Obj} */ item) => item.index === index);
}

/**
 * @param {Obj} session
 * @param {number} index
 * @param {Uint8Array} claimantPublicKey
 * @returns {Obj}
 */
export function releaseShare(session, index, claimantPublicKey) {
  const envelope = currentEnvelope(session);
  const guardian = guardianByIndex(session, index);
  const record = envelope.shares.find((/** @type {Obj} */ item) => item.index === index);
  if (!guardian || !record) return { ok: false, detail: "guardian missing" };
  if (guardian.state !== "ACTIVE" || record.state !== "ACTIVE") return { ok: false, detail: "guardian is not active" };
  const shared = ml_kem768.decapsulate(unb64(record.kemCiphertext), guardian.secretKey);
  const kek = derive(shared, unb64(record.salt), [envelope.vaultId, String(envelope.epoch), envelope.packageDigest, guardian.fingerprint, String(index), "AES-KWP"]);
  let share;
  try {
    share = unwrapShare(kek, unb64(record.wrappedShare));
  } catch {
    return { ok: false, detail: "share unwrap failed" };
  }
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(claimantPublicKey);
  const sessionSalt = random(32);
  const sessionKek = derive(sharedSecret, sessionSalt, [envelope.vaultId, String(envelope.epoch), envelope.packageDigest, "claimant-session", String(index), "AES-KWP"]);
  return {
    ok: true,
    index,
    vaultId: envelope.vaultId,
    epoch: envelope.epoch,
    packageDigest: envelope.packageDigest,
    kemCiphertext: b64(cipherText),
    salt: b64(sessionSalt),
    wrappedShare: b64(wrapShare(sessionKek, share)),
  };
}

/**
 * @param {Obj} session
 * @param {Obj[]} releases
 * @param {Uint8Array} claimantSecretKey
 * @returns {Promise<Obj>}
 */
export async function recoverWithReleases(session, releases, claimantSecretKey) {
  if (!Array.isArray(releases) || new Set(releases.map((item) => item?.index)).size < 2) {
    return { ok: false, detail: "two distinct guardian releases are required" };
  }
  const envelope = currentEnvelope(session);
  const shares = [];
  try {
    for (const release of releases) {
      if (!release || release.ok === false) return { ok: false, detail: release?.detail || "release was not usable" };
      if (release.vaultId !== envelope.vaultId || release.epoch !== envelope.epoch || release.packageDigest !== envelope.packageDigest) {
        return { ok: false, detail: "release is for a different file, epoch, or digest" };
      }
      const shared = ml_kem768.decapsulate(unb64(release.kemCiphertext), claimantSecretKey);
      const kek = derive(shared, unb64(release.salt), [envelope.vaultId, String(envelope.epoch), envelope.packageDigest, "claimant-session", String(release.index), "AES-KWP"]);
      try {
        shares.push(unwrapShare(kek, unb64(release.wrappedShare)));
      } catch {
        return { ok: false, detail: "claimant could not unwrap a share" };
      }
    }
    const root = await combine(shares);
    const kek = derive(root, unb64(envelope.recoveryWrap.salt), [envelope.vaultId, String(envelope.epoch), envelope.packageDigest, "recovery-root", "AES-KW"]);
    const dek = unwrapKey(kek, unb64(envelope.recoveryWrap.wrappedDek));
    const plain = openFile(dek, unb64(envelope.nonce), unb64(envelope.ciphertext));
    const matched = session.plaintext == null || plain === session.plaintext;
    return {
      ok: matched,
      plaintext: plain,
      packageDigest: session.packageDigest,
      detail: matched ? "2-of-3 recovery opened the synthetic file" : "plaintext mismatch",
    };
  } catch {
    return { ok: false, detail: "recovery failed closed" };
  }
}

/**
 * @param {Obj} session
 * @returns {Promise<Obj>}
 */
export async function rotateRecipient(session) {
  const before = session.ciphertext.slice();
  const beforeDigest = session.packageDigest;
  const beforeAnchor = currentEnvelope(session).anchor.digest;
  const nextKeys = ml_kem768.keygen();
  const epoch = session.epoch + 1;
  session.epoch = epoch;
  const recipient = { id: `owner-${epoch}`, publicKey: nextKeys.publicKey, fingerprint: fingerprint(nextKeys.publicKey) };
  const registry = session.registry.map((/** @type {Obj} */ item) => (item.keyId === "owner-1" || item.keyId.startsWith("owner-") ? { ...item, state: item.state === "ACTIVE" ? "RETIRED" : item.state } : item));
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
      registry,
      previousEnvelopeDigest: currentEnvelope(session).envelopeDigest,
    }),
    session.signing,
  );
  session.primarySk = nextKeys.secretKey;
  session.primaryPk = nextKeys.publicKey;
  session.registry = registry;
  session.envelopes.push(envelope);
  const unchanged = bytesToHex(before) === bytesToHex(session.ciphertext) && session.packageDigest === beforeDigest;
  return { ok: unchanged && envelope.anchor.digest !== beforeAnchor, ciphertextUnchanged: unchanged, previousAnchor: beforeAnchor, detail: "rotation changed the sidecar only" };
}

/**
 * @param {Obj} session
 * @returns {Promise<Obj>}
 */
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
      registry: session.registry,
      previousEnvelopeDigest: currentEnvelope(session).envelopeDigest,
    }),
    session.signing,
  );
  envelope.supersedes = oldDigest;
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

/**
 * @param {Obj} session
 * @returns {Obj}
 */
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
 * @param {Obj} bundle
 * @returns {Obj}
 */
export function verifyBundle(bundle) {
  const envelope = bundle?.envelope ?? bundle;
  if (!envelope || envelope.type !== ENVELOPE_TYPE) return { ok: false, checks: { package_integrity: false }, detail: "not a continuity envelope" };
  const { signatures, envelopeDigest, supersedes, compromise: compromiseNote, ...body } = envelope;
  let canonicalBody = "";
  try {
    canonicalBody = canonical(body);
    assertNoDuplicateKeys(canonicalBody);
  } catch (error) {
    return { ok: false, checks: { package_integrity: false }, detail: /** @type {Error} */ (error).message };
  }
  const pre = { ...body, anchor: { ...body.anchor, digest: null } };
  const signature = verifySignatures(body, signatures, body.registry ?? []);
  const checks = {
    package_integrity: envelopeDigest === digestBytes(utf8(canonicalBody)) && body.anchor?.digest === digestBytes(utf8(canonical(pre))),
    both_signatures: signature.ok,
    live_provider_off: body.liveProvider === false,
    external_proof_unavailable: body.externalProof === "unavailable",
    synthetic_only: body.environment === "synthetic",
  };
  return {
    ok: Boolean(checks.package_integrity && checks.both_signatures),
    checks,
    detail: signature.ok ? "both demo signatures matched the canonical envelope" : signature.detail,
    limits: body.limits ?? [],
    ignored: { supersedes, compromiseNote },
  };
}

/**
 * @param {Obj} session
 * @returns {Obj}
 */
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
  const kits = session.guardians.map((/** @type {Obj} */ guardian) => ({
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

/**
 * @param {Obj} kit
 * @param {Uint8Array} claimantPublicKey
 * @returns {Obj}
 */
export function guardianReleaseFromKit(kit, claimantPublicKey) {
  if (!kit || kit.type !== "qv-guardian-kit@1") return { ok: false, detail: "not a guardian kit" };
  const standIn = {
    guardians: [{
      id: kit.id,
      index: kit.index,
      fingerprint: kit.fingerprint,
      state: kit.state || "ACTIVE",
      secretKey: unb64(kit.secretKeyB64),
    }],
    envelopes: [kit.publicEnvelope],
  };
  return releaseShare(standIn, kit.index, claimantPublicKey);
}

/**
 * @param {Obj} publicPack
 * @param {Obj[]} releases
 * @param {Uint8Array} claimantSecretKey
 * @returns {Promise<Obj>}
 */
export async function claimantOpenFromPack(publicPack, releases, claimantSecretKey) {
  if (!publicPack || publicPack.type !== "qv-profile-public@1") return { ok: false, detail: "not a public profile pack" };
  const opened = await recoverWithReleases(
    {
      plaintext: null,
      packageDigest: publicPack.envelope.packageDigest,
      envelopes: [publicPack.envelope],
    },
    releases,
    claimantSecretKey,
  );
  if (typeof opened.plaintext !== "string") return opened;
  if (publicPack.plaintextCommitment && commitmentOf(opened.plaintext) !== publicPack.plaintextCommitment) {
    return { ok: false, detail: "plaintext commitment did not match" };
  }
  return { ...opened, ok: true };
}

/**
 * @param {string} [plaintext]
 * @returns {Promise<Obj>}
 */
export async function rehearseProfiles(plaintext = "synthetic-canary-qvitrn") {
  const session = await createSession(plaintext);
  const { publicPack, kits } = exportProfileKits(session);
  const publicText = JSON.stringify(publicPack);
  const leaked = /secretKey|primarySk|dekB64/.test(publicText);
  const claimant = ml_kem768.keygen();
  const one = guardianReleaseFromKit(kits[0], claimant.publicKey);
  const alone = await claimantOpenFromPack(publicPack, [one], claimant.secretKey);
  const second = guardianReleaseFromKit(kits[1], claimant.publicKey);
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

/**
 * @param {number} index
 * @returns {Obj}
 */
export function createGuardianIdentity(index) {
  const n = Number(index);
  if (![1, 2, 3].includes(n)) return { ok: false, detail: "guardian index must be 1, 2, or 3" };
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

/**
 * @param {Obj} card
 */
function cardToGuardian(card) {
  if (!card || card.type !== "qv-guardian-public@1") throw new Error("not a guardian public card");
  if (card.secretKeyB64 || card.secretKey) throw new Error("public card carried a secret");
  const publicKey = unb64(card.publicKeyB64);
  if (fingerprint(publicKey) !== card.fingerprint) throw new Error("fingerprint does not match the public key");
  return { id: card.id, index: card.index, publicKey, fingerprint: card.fingerprint, state: card.state || "ACTIVE" };
}

/**
 * @param {string} plaintext
 * @param {Obj[]} cards
 * @returns {Promise<Obj>}
 */
export async function createOwnerPack(plaintext, cards) {
  if (!Array.isArray(cards) || cards.length !== 3) return { ok: false, detail: "three public cards are required" };
  let guardians;
  try {
    guardians = cards.map(cardToGuardian).sort((a, b) => a.index - b.index);
  } catch (error) {
    return { ok: false, detail: /** @type {Error} */ (error).message };
  }
  if (guardians.map((item) => item.index).join(",") !== "1,2,3") return { ok: false, detail: "cards must be guardians 1, 2, and 3" };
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
      registry,
      previousEnvelopeDigest: null,
    }),
    signing,
  );
  return {
    ok: true,
    publicPack: {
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
    },
    ownerKey: {
      type: "qv-owner-primary@1",
      vaultId,
      secretKeyB64: b64(primary.secretKey),
      warning: "Owner device only. This is not a guardian key.",
    },
  };
}

/**
 * @param {Obj} publicPack
 * @param {Obj} ownerKey
 * @returns {Obj}
 */
export function openPackWithOwnerKey(publicPack, ownerKey) {
  if (!publicPack?.envelope || !ownerKey?.secretKeyB64) return { ok: false, detail: "pack or owner key missing" };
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
    return { ok: false, detail: "plaintext commitment did not match" };
  }
  return { ...opened, ok: true };
}

/**
 * @param {Obj} identity
 * @param {Obj} publicPack
 * @param {Uint8Array} claimantPublicKey
 * @returns {Obj}
 */
export function releaseFromIdentity(identity, publicPack, claimantPublicKey) {
  if (!identity || identity.type !== "qv-guardian-identity@1") return { ok: false, detail: "not a guardian identity" };
  if (!publicPack?.envelope) return { ok: false, detail: "public pack missing" };
  return guardianReleaseFromKit(
    {
      type: "qv-guardian-kit@1",
      id: identity.id,
      index: identity.index,
      fingerprint: identity.fingerprint,
      state: identity.state || "ACTIVE",
      secretKeyB64: identity.secretKeyB64,
      publicEnvelope: publicPack.envelope,
    },
    claimantPublicKey,
  );
}

/** @returns {Obj} */
export function createClaimant() {
  const keys = ml_kem768.keygen();
  return {
    publicCard: { type: "qv-claimant-public@1", publicKeyB64: b64(keys.publicKey) },
    secretKeyB64: b64(keys.secretKey),
  };
}

/**
 * @param {string} [plaintext]
 * @returns {Promise<Obj>}
 */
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
  const packLeak = /secretKey|primarySk|dekB64/.test(JSON.stringify(owner.publicPack));
  const claimant = createClaimant();
  const claimantPk = unb64(claimant.publicCard.publicKeyB64);
  const claimantSk = unb64(claimant.secretKeyB64);
  const one = releaseFromIdentity(made[0].identity, owner.publicPack, claimantPk);
  const alone = await claimantOpenFromPack(owner.publicPack, [one], claimantSk);
  const second = releaseFromIdentity(made[1].identity, owner.publicPack, claimantPk);
  const opened = await claimantOpenFromPack(owner.publicPack, [one, second], claimantSk);
  const other = ml_kem768.keygen();
  const left = releaseFromIdentity(made[0].identity, owner.publicPack, other.publicKey);
  const right = releaseFromIdentity(made[2].identity, owner.publicPack, other.publicKey);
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

/**
 * @param {string} [plaintext]
 * @returns {Promise<Obj>}
 */
export async function rehearseFileExchange(plaintext = "file-exchange-canary") {
  /** @type {Record<number, Obj>} */
  const devices = {
    1: createGuardianIdentity(1),
    2: createGuardianIdentity(2),
    3: createGuardianIdentity(3),
  };
  if ([1, 2, 3].some((index) => devices[index].ok !== true)) {
    return fileExchangeFail("identity failed");
  }
  let wireCards;
  /** @type {Obj} */
  let wirePack;
  let wireClaimant;
  try {
    wireCards = [1, 2, 3].map((index) => publicHandoff(devices[index].publicCard));
  } catch (error) {
    return fileExchangeFail(/** @type {Error} */ (error).message);
  }
  const owner = await createOwnerPack(plaintext, wireCards);
  if (!owner.ok) return fileExchangeFail(owner.detail);
  try {
    wirePack = publicHandoff(owner.publicPack);
    const claimantDevice = createClaimant();
    wireClaimant = publicHandoff(claimantDevice.publicCard);
    const claimantPk = unb64(wireClaimant.publicKeyB64);
    const claimantSk = unb64(claimantDevice.secretKeyB64);
    const pair12 = [1, 2].map((index) => publicHandoff(releaseFromIdentity(devices[index].identity, wirePack, claimantPk)));
    const alone = await claimantOpenFromPack(wirePack, [pair12[0]], claimantSk);
    const opened = await claimantOpenFromPack(wirePack, pair12, claimantSk);
    const other = createClaimant();
    const otherPk = unb64(other.publicCard.publicKeyB64);
    const pair23 = [2, 3].map((index) => publicHandoff(releaseFromIdentity(devices[index].identity, wirePack, otherPk)));
    const opened23 = await claimantOpenFromPack(wirePack, pair23, unb64(other.secretKeyB64));
    const primary = openPackWithOwnerKey(wirePack, owner.ownerKey);
    const ownerKeyOnWire = JSON.stringify(wirePack).includes(owner.ownerKey.secretKeyB64);
    const steps = [
      { id: "handoff-cards-public", expected: "public", actual: "public", ok: true, network: false },
      { id: "handoff-owner-key-stays", expected: "local", actual: ownerKeyOnWire ? "on-wire" : "local", ok: ownerKeyOnWire === false, network: false },
      { id: "handoff-primary-open", expected: "open", actual: primary.ok ? "open" : primary.detail, ok: primary.ok === true, network: false },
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
  } catch (error) {
    return fileExchangeFail(/** @type {Error} */ (error).message);
  }
}

/**
 * @param {unknown} value
 */
function publicHandoff(value) {
  const text = JSON.stringify(value);
  if (/secretKey|secretKeyB64|primarySk|dekB64|ownerKey/.test(text)) throw new Error("a secret crossed the handoff");
  return JSON.parse(text);
}

/**
 * @param {string} detail
 */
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

export function legacyLostKey() {
  return {
    ok: false,
    recoverable: false,
    detail: "If the original key is lost and no recovery wrap was created while the file could still be opened, a new sidecar cannot recover it. An anchor does not restore key material.",
  };
}

/**
 * @param {string} [plaintext]
 * @returns {Promise<Obj>}
 */
export async function rehearse(plaintext = "synthetic-canary-qvitrn") {
  const session = await createSession(plaintext);
  const steps = [];
  const primary = openWithPrimary(session);
  steps.push({ id: "primary-open", expected: "open", actual: primary.ok ? "open" : primary.detail, ok: primary.ok, network: false });
  const claimant = ml_kem768.keygen();
  const one = releaseShare(session, 1, claimant.publicKey);
  const alone = await recoverWithReleases(session, [one], claimant.secretKey);
  steps.push({ id: "one-share", expected: "fail", actual: alone.ok ? "opened" : "fail", ok: alone.ok === false, network: false });
  const pairs = [
    [1, 2],
    [1, 3],
    [2, 3],
  ];
  for (const [a, b] of pairs) {
    const keys = ml_kem768.keygen();
    const left = releaseShare(session, a, keys.publicKey);
    const right = releaseShare(session, b, keys.publicKey);
    const opened = await recoverWithReleases(session, [left, right], keys.secretKey);
    steps.push({ id: `pair-${a}-${b}`, expected: "open", actual: opened.ok ? "open" : opened.detail, ok: opened.ok === true, network: false });
  }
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
  steps.push({ id: "offline-bundle", expected: "verify", actual: verified.ok ? "verify" : verified.detail, ok: verified.ok === true, network: false });
  const gates = [
    { id: "artifact-integrity", result: verified.ok ? "PASS" : "FAIL", evidence: "verifyBundle" },
    { id: "key-continuity", result: steps.filter((step) => ["primary-open", "one-share", "pair-1-2", "pair-1-3", "pair-2-3"].includes(step.id)).every((step) => step.ok) ? "PASS" : "FAIL", evidence: "rehearse pairs" },
    { id: "rotation", result: rotated.ciphertextUnchanged && broken.ok ? "PASS" : "FAIL", evidence: "rotateRecipient + compromise" },
    { id: "evidence-availability", result: bundle.envelope.externalProof === "unavailable" && verified.ok ? "PASS" : "FAIL", evidence: "bundle carries ciphertext; mirror bytes are not assumed" },
    { id: "real-world-validation", result: "UNKNOWN", evidence: "no buyer, no paid pilot, no independent review" },
  ];
  return { session, steps, gates, bundle, verified, liveProvider: false, network: false };
}

/**
 * @param {Obj} release
 * @returns {Obj}
 */
export function corruptShare(release) {
  const bytes = unb64(release.wrappedShare);
  bytes[0] ^= 0xff;
  return { ...release, wrappedShare: b64(bytes) };
}

export { hexToBytes };
