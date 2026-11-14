/**
 * qv-lattice@2
 * Does not read or write qv-key-continuity@1, vault@2, or hybridAesKey.
 *
 * Together:
 * - two-level threshold (2 of 3 groups)
 * - Feldman share checks before combine (secp256k1, classical, owner-dealt, not DKG)
 * - SHA-384 of each share byte string inside the dual-signed pack, so a swapped share fails even if the classical check is forged
 * - file key wrap: ML-KEM-1024+P-384 and X25519, HKDF-SHA-384 (qv-triple-hybrid@1)
 * - dual signatures ML-DSA-87 and SLH-DSA-SHA2-256f, both NIST category 5, one process
 * - claimant-bound release, epoch settlement that does not recall a kept old pack
 *
 * Not a new hardness assumption. Not an audit. Not a mailbox, seed tool, or identity product.
 */
import { aeskw, aeskwp, gcm } from "@noble/ciphers/aes.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, randomBytes } from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";
import { Fn, Point } from "../secp-compat.mjs";
import { canonical } from "./envelope.mjs";
import { HYBRID_ID, PUBLIC_KEY_BYTES, hybridDecapsulate, hybridEncapsulate, hybridKeygen, hybridSelfCheck } from "./hybrid3.mjs";
import { createSigner, pinnedDual } from "../trust/trust.mjs";

/**
 * A refusal. Typed loosely so callers can read the success shape after checking ok.
 * @param {string} detail
 * @returns {any}
 */
function refuse(detail) {
  return { ok: false, detail };
}

export { hybridSelfCheck };
export const LATTICE_TYPE = "qv-lattice@2";
export const VAULT_TYPE = "qv-vault@4";
export const DSA_ID = "ML-DSA-87";
export const SLH_ID = "SLH-DSA-SHA2-256f";
export { HYBRID_ID };

export const LATTICE_PURPOSE = "lattice-note";

export const LATTICE_POLICY = {
  type: "qv-two-level@1",
  groupThreshold: 2,
  groups: [
    { id: "devices", index: 1, memberThreshold: 1, members: [1, 2] },
    { id: "custodians", index: 2, memberThreshold: 2, members: [1, 2, 3] },
    { id: "offline", index: 3, memberThreshold: 1, members: [1] },
  ],
};

const te = new TextEncoder();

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

/** @param {any} [value] */
function digestBytes(value) {
  const bytes = typeof value === "string" ? utf8(value) : value;
  return `sha384:${bytesToHex(sha384(bytes))}`;
}

function randomScalar() {
  for (;;) {
    try {
      const value = Fn.fromBytes(randomBytes(32));
      if (!Fn.is0(value)) return value;
    } catch {
      /* byte string was outside the group order */
    }
  }
}

/** @param {any} [ikm] @param {any} [salt] @param {any} [parts] */
function derive(ikm, salt, parts) {
  return hkdf(sha384, ikm, salt, utf8(["qv-lattice@2", ...parts].join("|")), 32);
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

/** @param {any} [secret] @param {any} [indexes] @param {any} [threshold] */
function dealPolynomial(secret, indexes, threshold) {
  const coeffs = [secret];
  for (let i = 1; i < threshold; i += 1) coeffs.push(randomScalar());
  const shares = indexes.map(/** @param {any} [index] */ (index) => {
    let y = Fn.ZERO;
    let xPow = Fn.ONE;
    const x = Fn.create(BigInt(index));
    for (const coeff of coeffs) {
      y = Fn.add(y, Fn.mul(coeff, xPow));
      xPow = Fn.mul(xPow, x);
    }
    return { index, value: y };
  });
  const commitments = coeffs.map((coeff) => Point.BASE.multiply(coeff).toBytes(true));
  return { shares, commitments };
}

/** @param {any} [index] @param {any} [value] @param {any} [commitmentBytes] */
function verifyFeldman(index, value, commitmentBytes) {
  let rhs = Point.ZERO;
  let power = Fn.ONE;
  const x = Fn.create(BigInt(index));
  for (const bytes of commitmentBytes) {
    if (!Fn.is0(power)) rhs = rhs.add(Point.fromBytes(bytes).multiply(power));
    power = Fn.mul(power, x);
  }
  if (Fn.is0(value)) return rhs.equals(Point.ZERO);
  return Point.BASE.multiply(value).equals(rhs);
}

/** @param {any} [shares] */
function combine(shares) {
  let acc = Fn.ZERO;
  const xs = shares.map(/** @param {any} [share] */ (share) => Fn.create(BigInt(share.index)));
  for (let i = 0; i < shares.length; i += 1) {
    let lam = Fn.ONE;
    for (let j = 0; j < shares.length; j += 1) {
      if (i === j) continue;
      const num = Fn.neg(xs[j]);
      const den = Fn.sub(xs[i], xs[j]);
      lam = Fn.mul(lam, Fn.mul(num, Fn.inv(den)));
    }
    acc = Fn.add(acc, Fn.mul(shares[i].value, lam));
  }
  return acc;
}

export function feldmanSelfCheck() {
  const secret = randomScalar();
  const dealt = dealPolynomial(secret, [1, 2, 3], 2);
  const good = dealt.shares.every(/** @param {any} [share] */ (share) => verifyFeldman(share.index, share.value, dealt.commitments));
  const tampered = Fn.add(dealt.shares[0].value, Fn.ONE);
  const bad = verifyFeldman(dealt.shares[0].index, tampered, dealt.commitments);
  const root = combine(dealt.shares.slice(0, 2));
  const bound = verifyFeldman(0, root, dealt.commitments);
  return { ok: good && !bad && Fn.eql(root, secret) && bound, good, badRejected: !bad, reconstructed: Fn.eql(root, secret), commitmentBindsSecret: bound };
}

/** @param {any} [publicKey] */
function fingerprint(publicKey) {
  return `sha384:${bytesToHex(sha384(publicKey)).slice(0, 32)}`;
}

/** @param {any} [body] */
function signedBytes(body) {
  return utf8(`qv-lattice@2|${digestBytes(utf8(canonical(body)))}`);
}

/** @param {any} [body] @param {any} [signing] */
function signBody(body, signing) {
  const bytes = signedBytes(body);
  return {
    label: "SIMULATED_DUAL_SIGNATURE",
    message: "Both signatures are over the SHA-384 of these canonical bytes. They were produced in one process, not two devices. Both algorithms are NIST category 5.",
    mlDsa87: { algorithm: DSA_ID, keyId: signing.dsaId, publicKey: b64(signing.dsaPk), value: b64(ml_dsa87.sign(bytes, signing.dsaSk)) },
    slhDsa: { algorithm: SLH_ID, keyId: signing.slhId, publicKey: b64(signing.slhPk), value: b64(slh_dsa_sha2_256f.sign(bytes, signing.slhSk)) },
  };
}

/** @param {any} [body] @param {any} [signatures] @param {any} [registry] @param {any} [trust] */
function verifySignatures(body, signatures, registry, trust) {
  if (!signatures?.mlDsa87 || !signatures?.slhDsa) return refuse("both category-5 signatures are required");
  if (signatures.mlDsa87.algorithm !== DSA_ID || signatures.slhDsa.algorithm !== SLH_ID) {
    return refuse("unknown or downgraded signature algorithm");
  }
  const dsaKey = registry.find(/** @param {any} [item] */ (item) => item.keyId === signatures.mlDsa87.keyId && item.state === "ACTIVE");
  const slhKey = registry.find(/** @param {any} [item] */ (item) => item.keyId === signatures.slhDsa.keyId && item.state === "ACTIVE");
  if (!dsaKey || !slhKey) return refuse("signing key is not an active registry key");
  if (dsaKey.publicKey !== signatures.mlDsa87.publicKey || slhKey.publicKey !== signatures.slhDsa.publicKey) {
    return refuse("signing key is not the trust root");
  }
  if (!pinnedDual(trust, LATTICE_PURPOSE, signatures)) return refuse("signing key is not pinned in your trust root");
  let bytes;
  try {
    bytes = signedBytes(body);
  } catch (/** @type {any} */ error) {
    return refuse(error.message);
  }
  if (!ml_dsa87.verify(unb64(signatures.mlDsa87.value), bytes, unb64(dsaKey.publicKey))) {
    return refuse("ML-DSA-87 did not verify");
  }
  if (!slh_dsa_sha2_256f.verify(unb64(signatures.slhDsa.value), bytes, unb64(slhKey.publicKey))) {
    return refuse("SLH-DSA-SHA2-256f did not verify");
  }
  return { ok: true };
}

/** @param {any} [keyId] @param {any} [algorithm] @param {any} [publicKey] */
function registryEntry(keyId, algorithm, publicKey) {
  return { keyId, algorithm, publicKey: b64(publicKey), state: "ACTIVE", fingerprint: fingerprint(publicKey) };
}

/** @param {any} [publicKey] @param {any} [parts] */
function hybridWrap(publicKey, parts) {
  const { cipherText, sharedSecret } = hybridEncapsulate(publicKey);
  const salt = randomBytes(32);
  const kek = derive(sharedSecret, salt, parts);
  return { cipherText, salt, kek };
}

/** @param {any} [secretKey] @param {any} [cipherText] @param {any} [salt] @param {any} [wrapped] @param {any} [parts] @param {any} [share] */
function hybridUnwrap(secretKey, cipherText, salt, wrapped, parts, share) {
  const sharedSecret = hybridDecapsulate(cipherText, secretKey);
  const kek = derive(sharedSecret, salt, parts);
  return share ? unwrapShare(kek, wrapped) : unwrapKey(kek, wrapped);
}

/** @param {any} [value] @param {any} [key] */
function sharePayload(value, key) {
  const out = new Uint8Array(64);
  out.set(Fn.toBytes(value), 0);
  out.set(Fn.toBytes(key), 32);
  return out;
}

/** @param {any} [bytes] */
function splitPayload(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 64) throw new Error("share payload must be 64 bytes");
  return { value: Fn.fromBytes(bytes.subarray(0, 32)), key: Fn.fromBytes(bytes.subarray(32, 64)) };
}

/** @param {any} [key] @param {any} [salt] */
function keyCheckOf(key, salt) {
  return digestBytes(concatBytes(utf8("qv-lattice-keycheck@1|"), salt, Fn.toBytes(key)));
}

/** @param {any} [groupId] @param {any} [memberIndex] @param {any} [valueBytes] */
function shareBind(groupId, memberIndex, valueBytes) {
  return digestBytes(canonical({ t: "qv-share-bind@2", groupId, memberIndex, share: b64(valueBytes) }));
}

/** @param {any} [dek] @param {any} [plaintext] */
function sealFile(dek, plaintext) {
  const nonce = randomBytes(12);
  const ciphertext = gcm(dek, nonce).encrypt(utf8(plaintext));
  const packageDigest = digestBytes(canonical({ ciphertext: b64(ciphertext), nonce: b64(nonce) }));
  return { nonce, ciphertext, packageDigest };
}

/** @param {any} [dek] @param {any} [nonce] @param {any} [ciphertext] */
function openFile(dek, nonce, ciphertext) {
  return new TextDecoder().decode(gcm(dek, nonce).decrypt(ciphertext));
}

/** @param {any} [body] @param {any} [signing] */
function finish(body, signing) {
  const signatures = signBody(body, signing);
  return { ...body, signatures };
}

/** @param {any} [members] */
function publicMembers(members) {
  return members.map(/** @param {any} [member] */ (member) => ({
    groupId: member.groupId,
    groupIndex: member.groupIndex,
    memberIndex: member.memberIndex,
    publicKey: b64(member.publicKey),
    fingerprint: member.fingerprint,
  }));
}

/** @param {any} [value] @param {any} [secrets] */
function assertNoSecrets(value, secrets) {
  const text = JSON.stringify(value);
  for (const secret of secrets) {
    if (secret?.length && text.includes(b64(secret))) return false;
  }
  return true;
}

function generateMembers() {
  const members = [];
  for (const group of LATTICE_POLICY.groups) {
    for (const memberIndex of group.members) {
      const keys = hybridKeygen();
      members.push({
        groupId: group.id,
        groupIndex: group.index,
        memberIndex,
        publicKey: keys.publicKey,
        secretKey: keys.secretKey,
        fingerprint: fingerprint(keys.publicKey),
      });
    }
  }
  return members;
}

/** @param {any} [dek] @param {any} [vaultId] @param {any} [epoch] @param {any} [packageDigest] @param {any} [members] */
function dealRecovery(dek, vaultId, epoch, packageDigest, members) {
  const root = randomScalar();
  // H1: the file key comes from an independent secret that has no published point.
  // Feldman commitments cover only the root, which no longer feeds the key derivation.
  const keySecret = randomScalar();
  const groupDeal = dealPolynomial(root, LATTICE_POLICY.groups.map((group) => group.index), LATTICE_POLICY.groupThreshold);
  const keyDeal = dealPolynomial(keySecret, LATTICE_POLICY.groups.map((group) => group.index), LATTICE_POLICY.groupThreshold);
  /** @type {Record<string | number, any>} */
  const memberCommitments = {};
  const wrappedShares = [];
  for (const group of LATTICE_POLICY.groups) {
    const groupShare = groupDeal.shares.find(/** @param {any} [share] */ (share) => share.index === group.index);
    const groupKeyShare = keyDeal.shares.find(/** @param {any} [share] */ (share) => share.index === group.index);
    const memberDeal = dealPolynomial(groupShare.value, group.members, group.memberThreshold);
    const memberKeyDeal = dealPolynomial(groupKeyShare.value, group.members, group.memberThreshold);
    memberCommitments[group.id] = memberDeal.commitments.map((bytes) => b64(bytes));
    for (const share of memberDeal.shares) {
      const member = members.find(/** @param {any} [item] */ (item) => item.groupId === group.id && item.memberIndex === share.index);
      const keyShare = memberKeyDeal.shares.find(/** @param {any} [item] */ (item) => item.index === share.index);
      const valueBytes = sharePayload(share.value, keyShare.value);
      const parts = [vaultId, String(epoch), packageDigest, group.id, String(share.index), "member-share"];
      const wrapped = hybridWrap(member.publicKey, parts);
      wrappedShares.push({
        groupId: group.id,
        groupIndex: group.index,
        memberIndex: share.index,
        fingerprint: member.fingerprint,
        shareHash: shareBind(group.id, share.index, valueBytes),
        kemCiphertext: b64(wrapped.cipherText),
        salt: b64(wrapped.salt),
        wrappedShare: b64(wrapShare(wrapped.kek, valueBytes)),
      });
    }
  }
  const recoverySalt = randomBytes(32);
  const recoveryKek = derive(Fn.toBytes(keySecret), recoverySalt, [vaultId, String(epoch), packageDigest, "recovery-key"]);
  return {
    root,
    recoverySalt,
    keyCheck: keyCheckOf(keySecret, recoverySalt),
    wrappedDek: wrapKey(recoveryKek, dek),
    wrappedShares,
    groupCommitments: groupDeal.commitments.map((bytes) => b64(bytes)),
    memberCommitments,
  };
}

/** @param {any} [input] */
function bodyFor(input) {
  return {
    type: LATTICE_TYPE,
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
      hybrid: HYBRID_ID,
      hybridNote: "ML-KEM-1024+P-384 and X25519. HKDF-SHA-384 over both shared secrets. Salt is SHA-384 of both ciphertexts. Not vault@2 hybridAesKey. Not an X-Wing claim.",
      kdf: "HKDF-SHA-384",
      signatures: [DSA_ID, SLH_ID],
      signatureNote: "Both are NIST category 5. One process, not two devices. Signed message is the SHA-384 of the canonical body.",
      shareCheck: "Feldman-VSS-secp256k1+SHA-384",
      shareCheckNote: "Feldman is classical and owner-dealt, not distributed key generation. Each share's bytes are also hashed under that dual signature, so a swapped share fails without breaking secp256k1.",
    },
    policy: LATTICE_POLICY,
    deal: "OWNER_DEALT_FELDMAN_NOT_DKG",
    primaryWrap: input.primaryWrap,
    recoveryWrap: {
      algorithm: "AES-KW",
      salt: b64(input.recoverySalt),
      wrappedDek: b64(input.wrappedDek),
      keySource: "independent-shared-secret",
      keySourceNote: "The recovery key is HKDF-SHA-384 over a second shared secret that has no published commitment. The Feldman points cover a different value.",
      keyCheck: input.keyCheck,
    },
    feldman: {
      group: input.groupCommitments,
      members: input.memberCommitments,
    },
    shares: input.wrappedShares,
    members: input.members,
    registry: input.registry,
    previousEnvelopeDigest: input.previousEnvelopeDigest,
    limits: [
      "synthetic file only",
      "not an independent audit",
      "not a customer or a paid pilot",
      "one-process dual signature, not two witnessed devices",
      "Feldman checks a share against the commitments; the owner still chose the secret",
      "Feldman is secp256k1, so that check is not post-quantum",
      "the recovery key comes from a second shared secret with no published point, so solving a Feldman point does not open the file",
      "the share hash under the dual signature is the post-quantum binding of the share bytes",
      "settlement does not recall a kept copy of the previous pack",
      "vault@2 and hybridAesKey are not read or written",
      "own share encoding; no independent review of this app yet",
      "not a mailbox, a seed tool, or an identity product",
    ],
  };
}

/** @param {any} [epoch] @param {any} [signer] */
function newSigning(epoch, signer) {
  return {
    dsaId: `dsa-e${epoch}`,
    dsaPk: signer.dsa.publicKey,
    dsaSk: signer.dsa.secretKey,
    slhId: `slh-e${epoch}`,
    slhPk: signer.slh.publicKey,
    slhSk: signer.slh.secretKey,
  };
}

/** @param {any} [signing] */
function exportSigning(signing) {
  return {
    type: "qv-lattice-signing@1",
    dsaId: signing.dsaId,
    dsaPkB64: b64(signing.dsaPk),
    dsaSkB64: b64(signing.dsaSk),
    slhId: signing.slhId,
    slhPkB64: b64(signing.slhPk),
    slhSkB64: b64(signing.slhSk),
    warning: "Owner device only. Not on the public pack.",
  };
}

/** @param {any} [signing] */
function materializeSigning(signing) {
  if (signing?.dsaSk && signing?.slhSk) return signing;
  return {
    dsaId: signing.dsaId,
    dsaPk: unb64(signing.dsaPkB64),
    dsaSk: unb64(signing.dsaSkB64),
    slhId: signing.slhId,
    slhPk: unb64(signing.slhPkB64),
    slhSk: unb64(signing.slhSkB64),
  };
}

/** @param {any} [plaintext] */
export function createLattice(plaintext) {
  if (typeof plaintext !== "string" || plaintext.length < 1 || plaintext.length > 65536) {
    return refuse("plaintext must be 1 to 65536 characters");
  }
  const dek = randomBytes(32);
  const sealed = sealFile(dek, plaintext);
  const vaultId = `lattice-${bytesToHex(randomBytes(8))}`;
  const epoch = 1;
  const holderKeys = hybridKeygen();
  const holder = { id: "holder-e1", publicKey: holderKeys.publicKey, secretKey: holderKeys.secretKey, fingerprint: fingerprint(holderKeys.publicKey) };
  const members = generateMembers();
  const signer = createSigner(LATTICE_PURPOSE);
  const signing = newSigning(epoch, signer);
  const recovery = dealRecovery(dek, vaultId, epoch, sealed.packageDigest, members);
  const primaryParts = [vaultId, String(epoch), sealed.packageDigest, holder.fingerprint, "primary"];
  const primary = hybridWrap(holder.publicKey, primaryParts);
  const registry = [
    registryEntry(signing.dsaId, DSA_ID, signing.dsaPk),
    registryEntry(signing.slhId, SLH_ID, signing.slhPk),
    registryEntry(holder.id, HYBRID_ID, holder.publicKey),
  ];
  const envelope = finish(
    bodyFor({
      vaultId,
      epoch,
      packageDigest: sealed.packageDigest,
      nonce: sealed.nonce,
      ciphertext: sealed.ciphertext,
      primaryWrap: {
        recipientId: holder.id,
        recipientFingerprint: holder.fingerprint,
        kemCiphertext: b64(primary.cipherText),
        salt: b64(primary.salt),
        wrappedDek: b64(wrapKey(primary.kek, dek)),
      },
      recoverySalt: recovery.recoverySalt,
      wrappedDek: recovery.wrappedDek,
      keyCheck: recovery.keyCheck,
      groupCommitments: recovery.groupCommitments,
      memberCommitments: recovery.memberCommitments,
      wrappedShares: recovery.wrappedShares,
      members: publicMembers(members),
      registry,
      previousEnvelopeDigest: null,
    }),
    signing,
  );
  const publicPack = { type: "qv-lattice-pack@2", envelope };
  const secretBytes = [holder.secretKey, signing.dsaSk, signing.slhSk, ...members.map((member) => member.secretKey)];
  if (!assertNoSecrets(publicPack, secretBytes)) return refuse("public pack contained a secret");
  return {
    ok: true,
    publicPack,
    holder: {
      type: "qv-lattice-holder@1",
      secretKeyB64: b64(holder.secretKey),
      publicKeyB64: b64(holder.publicKey),
      warning: "Holder device only. Not a member share. Not vault@2.",
    },
    signing: exportSigning(signing),
    trust: signer.trust,
    signer,
    members: members.map((member) => ({
      type: "qv-lattice-member@1",
      groupId: member.groupId,
      groupIndex: member.groupIndex,
      memberIndex: member.memberIndex,
      publicKeyB64: b64(member.publicKey),
      secretKeyB64: b64(member.secretKey),
    })),
    detail: "Lattice pack sealed. vault@2 was not touched.",
  };
}

/** @param {any} [pack] @param {any} [trust] */
export function verifyLattice(pack, trust) {
  const envelope = pack?.envelope ?? pack;
  if (!envelope || envelope.type !== LATTICE_TYPE) return refuse("not a qv-lattice@2 pack");
  if (envelope.algorithms?.hybrid !== HYBRID_ID) return refuse("hybrid algorithm mismatch");
  const { signatures, ...body } = envelope;
  return verifySignatures(body, signatures, envelope.registry ?? [], trust);
}

/** @param {any} [pack] */
function envelopeOf(pack) {
  return pack?.envelope ?? pack;
}

/** @param {any} [pack] @param {any} [holder] @param {any} [trust] */
export function openHolder(pack, holder, trust) {
  const verified = verifyLattice(pack, trust);
  if (!verified.ok) return verified;
  const envelope = envelopeOf(pack);
  try {
    const secret = unb64(holder.secretKeyB64 ?? holder.secretKey);
    const wrap = envelope.primaryWrap;
    const dek = hybridUnwrap(secret, unb64(wrap.kemCiphertext), unb64(wrap.salt), unb64(wrap.wrappedDek), [
      envelope.vaultId,
      String(envelope.epoch),
      envelope.packageDigest,
      wrap.recipientFingerprint,
      "primary",
    ], false);
    const plaintext = openFile(dek, unb64(envelope.nonce), unb64(envelope.ciphertext));
    return { ok: true, plaintext, detail: "Holder key opened the file. No share was combined." };
  } catch {
    return refuse("holder key did not open this pack");
  }
}

/** @param {any} [envelope] @param {any} [groupId] */
function commitmentBytes(envelope, groupId) {
  const encoded = groupId ? envelope.feldman.members[groupId] : envelope.feldman.group;
  return encoded.map(/** @param {any} [item] */ (item) => unb64(item));
}

/** @param {any} [identity] @param {any} [pack] @param {any} [trust] */
export function openOwnShare(identity, pack, trust) {
  const verified = verifyLattice(pack, trust);
  if (!verified.ok) return verified;
  return readShare(identity, envelopeOf(pack));
}

/** @param {any} [identity] @param {any} [envelope] */
function readShare(identity, envelope) {
  const record = envelope.shares.find(/** @param {any} [share] */ (share) => share.groupId === identity.groupId && share.memberIndex === identity.memberIndex);
  if (!record) return refuse("no share for that member");
  try {
    const valueBytes = hybridUnwrap(unb64(identity.secretKeyB64), unb64(record.kemCiphertext), unb64(record.salt), unb64(record.wrappedShare), [
      envelope.vaultId,
      String(envelope.epoch),
      envelope.packageDigest,
      identity.groupId,
      String(identity.memberIndex),
      "member-share",
    ], true);
    if (shareBind(identity.groupId, identity.memberIndex, valueBytes) !== record.shareHash) {
      return { ok: false, detail: `member ${identity.groupId}/${identity.memberIndex} failed the SHA-384 share binding` };
    }
    const { value, key } = splitPayload(valueBytes);
    if (!verifyFeldman(identity.memberIndex, value, commitmentBytes(envelope, identity.groupId))) {
      return { ok: false, detail: `member ${identity.groupId}/${identity.memberIndex} failed the Feldman check` };
    }
    return { ok: true, share: { groupId: identity.groupId, groupIndex: identity.groupIndex, memberIndex: identity.memberIndex, value, key }, shareHash: record.shareHash };
  } catch {
    return refuse("member share did not open");
  }
}

/** @param {any} [envelope] @param {any} [shares] */
function rootFromShares(envelope, shares) {
  const satisfied = [];
  for (const group of LATTICE_POLICY.groups) {
    const mine = shares.filter(/** @param {any} [share] */ (share) => share.groupId === group.id);
    if (mine.length < group.memberThreshold) continue;
    const unique = new Set(mine.map(/** @param {any} [share] */ (share) => share.memberIndex));
    if (unique.size !== mine.length) return { ok: false, detail: `duplicate member in ${group.id}` };
    for (const share of mine) {
      if (!verifyFeldman(share.memberIndex, share.value, commitmentBytes(envelope, group.id))) {
        return { ok: false, detail: `member ${group.id}/${share.memberIndex} failed the Feldman check before combine` };
      }
    }
    const groupSecret = combine(mine.slice(0, group.memberThreshold).map(/** @param {any} [share] */ (share) => ({ index: share.memberIndex, value: share.value })));
    const groupKey = combine(mine.slice(0, group.memberThreshold).map(/** @param {any} [share] */ (share) => ({ index: share.memberIndex, value: share.key })));
    if (!verifyFeldman(group.index, groupSecret, commitmentBytes(envelope, null))) {
      return { ok: false, detail: `group ${group.id} does not match the group commitment` };
    }
    satisfied.push({ index: group.index, value: groupSecret, key: groupKey, id: group.id });
  }
  if (satisfied.length < LATTICE_POLICY.groupThreshold) {
    return { ok: false, detail: `need ${LATTICE_POLICY.groupThreshold} satisfied groups, have ${satisfied.length}` };
  }
  const root = combine(satisfied.slice(0, LATTICE_POLICY.groupThreshold).map((share) => ({ index: share.index, value: share.value })));
  if (!verifyFeldman(0, root, commitmentBytes(envelope, null))) {
    return refuse("reconstructed root does not match the published commitment");
  }
  const keySecret = combine(satisfied.slice(0, LATTICE_POLICY.groupThreshold).map((share) => ({ index: share.index, value: share.key })));
  if (keyCheckOf(keySecret, unb64(envelope.recoveryWrap.salt)) !== envelope.recoveryWrap.keyCheck) {
    return refuse("reconstructed key secret does not match the signed key check");
  }
  return { ok: true, root: keySecret, groups: satisfied.slice(0, LATTICE_POLICY.groupThreshold).map((share) => share.id) };
}

/** @param {any} [envelope] @param {any} [root] */
function plaintextFromRoot(envelope, root) {
  const dek = unwrapKey(
    derive(Fn.toBytes(root), unb64(envelope.recoveryWrap.salt), [envelope.vaultId, String(envelope.epoch), envelope.packageDigest, "recovery-key"]),
    unb64(envelope.recoveryWrap.wrappedDek),
  );
  const plaintext = openFile(dek, unb64(envelope.nonce), unb64(envelope.ciphertext));
  return { plaintext, dek };
}

/** @param {any} [pack] @param {any} [members] @param {any} [picks] @param {any} [trust] */
export function recoverSelection(pack, members, picks, trust) {
  const verified = verifyLattice(pack, trust);
  if (!verified.ok) return verified;
  const envelope = envelopeOf(pack);
  const shares = [];
  for (const pick of picks) {
    const member = members.find(/** @param {any} [item] */ (item) => item.groupId === pick.groupId && item.memberIndex === pick.memberIndex);
    if (!member) return refuse("missing member secret");
    const opened = readShare(member, envelope);
    if (!opened.ok) return opened;
    shares.push(opened.share);
  }
  const root = rootFromShares(envelope, shares);
  if (!root.ok) return root;
  try {
    const opened = plaintextFromRoot(envelope, root.root);
    return { ok: true, plaintext: opened.plaintext, groups: root.groups, detail: `Opened from groups ${root.groups.join(" + ")}.` };
  } catch {
    return refuse("shares verified but the file key did not open");
  }
}

/** @param {any} [publicKey] */
function claimantFingerprint(publicKey) {
  return digestBytes(publicKey);
}

export function createClaimant() {
  const keys = hybridKeygen();
  return {
    publicCard: { type: "qv-lattice-claimant@1", publicKeyB64: b64(keys.publicKey), fingerprint: claimantFingerprint(keys.publicKey) },
    secretKeyB64: b64(keys.secretKey),
  };
}

/** @param {any} [signing] @param {any} [pack] @param {any} [claimantPublicKey] @param {any} [trust] */
export function authorizeClaimant(signing, pack, claimantPublicKey, trust) {
  const verified = verifyLattice(pack, trust);
  if (!verified.ok) return verified;
  const envelope = envelopeOf(pack);
  let pk;
  let signer;
  try {
    pk = claimantPublicKey instanceof Uint8Array ? claimantPublicKey : unb64(claimantPublicKey.publicKeyB64 ?? claimantPublicKey);
    if (pk.length !== PUBLIC_KEY_BYTES) return refuse("claimant public key is not the triple hybrid");
    signer = materializeSigning(signing);
  } catch (/** @type {any} */ error) {
    return refuse(error.message);
  }
  const body = {
    type: "qv-lattice-auth@1",
    vaultId: envelope.vaultId,
    epoch: envelope.epoch,
    packageDigest: envelope.packageDigest,
    claimantFingerprint: claimantFingerprint(pk),
    nonce: b64(randomBytes(16)),
  };
  return { ok: true, auth: { ...body, signatures: signBody(body, signer) } };
}

/** @param {any} [auth] @param {any} [envelope] @param {any} [trust] */
function verifyAuth(auth, envelope, trust) {
  if (!auth || auth.type !== "qv-lattice-auth@1") return refuse("claimant authorization missing");
  const { signatures, ...body } = auth;
  if (body.vaultId !== envelope.vaultId || body.epoch !== envelope.epoch || body.packageDigest !== envelope.packageDigest) {
    return refuse("authorization is for a different file, epoch, or digest");
  }
  const checked = verifySignatures(body, signatures, envelope.registry ?? [], trust);
  if (!checked.ok) return checked;
  return { ok: true, claimantFingerprint: body.claimantFingerprint, nonce: body.nonce };
}

/** @param {any} [identity] @param {any} [pack] @param {any} [claimantPublicKey] @param {any} [auth] @param {any} [trust] */
export function releaseFromMember(identity, pack, claimantPublicKey, auth, trust) {
  const verified = verifyLattice(pack, trust);
  if (!verified.ok) return verified;
  const envelope = envelopeOf(pack);
  const authCheck = verifyAuth(auth, envelope, trust);
  if (!authCheck.ok) return authCheck;
  let claimant;
  try {
    claimant = claimantPublicKey instanceof Uint8Array ? claimantPublicKey : unb64(claimantPublicKey.publicKeyB64 ?? claimantPublicKey);
  } catch {
    return refuse("claimant public key missing");
  }
  if (claimantFingerprint(claimant) !== authCheck.claimantFingerprint) return refuse("authorization is for a different claimant");
  const own = readShare(identity, envelope);
  if (!own.ok) return own;
  const parts = [envelope.vaultId, String(envelope.epoch), envelope.packageDigest, authCheck.claimantFingerprint, authCheck.nonce, identity.groupId, String(identity.memberIndex)];
  const wrapped = hybridWrap(claimant, parts);
  return {
    ok: true,
    release: {
      type: "qv-lattice-release@2",
      groupId: identity.groupId,
      groupIndex: identity.groupIndex,
      memberIndex: identity.memberIndex,
      vaultId: envelope.vaultId,
      epoch: envelope.epoch,
      packageDigest: envelope.packageDigest,
      claimantFingerprint: authCheck.claimantFingerprint,
      authNonce: authCheck.nonce,
      shareHash: own.shareHash,
      kemCiphertext: b64(wrapped.cipherText),
      salt: b64(wrapped.salt),
      wrappedShare: b64(wrapShare(wrapped.kek, sharePayload(own.share.value, own.share.key))),
    },
  };
}

/** @param {any} [pack] @param {any} [releases] @param {any} [claimantSecretKey] @param {any} [trust] */
function reconstructReleases(pack, releases, claimantSecretKey, trust) {
  const verified = verifyLattice(pack, trust);
  if (!verified.ok) return verified;
  const envelope = envelopeOf(pack);
  const secret = claimantSecretKey instanceof Uint8Array ? claimantSecretKey : unb64(claimantSecretKey);
  const shares = [];
  for (const release of releases) {
    if (release?.type !== "qv-lattice-release@2") return refuse("release type mismatch");
    if (release.vaultId !== envelope.vaultId || release.epoch !== envelope.epoch || release.packageDigest !== envelope.packageDigest) {
      return refuse("release is for a different file, epoch, or digest");
    }
    const record = envelope.shares.find(/** @param {any} [share] */ (share) => share.groupId === release.groupId && share.memberIndex === release.memberIndex);
    if (!record || release.shareHash !== record.shareHash) return refuse("release is not the signed share");
    try {
      const valueBytes = hybridUnwrap(secret, unb64(release.kemCiphertext), unb64(release.salt), unb64(release.wrappedShare), [
        envelope.vaultId,
        String(envelope.epoch),
        envelope.packageDigest,
        release.claimantFingerprint,
        release.authNonce,
        release.groupId,
        String(release.memberIndex),
      ], true);
      if (shareBind(release.groupId, release.memberIndex, valueBytes) !== record.shareHash) {
        return { ok: false, detail: `released share ${release.groupId}/${release.memberIndex} failed the SHA-384 share binding` };
      }
      const { value, key } = splitPayload(valueBytes);
      if (!verifyFeldman(release.memberIndex, value, commitmentBytes(envelope, release.groupId))) {
        return { ok: false, detail: `released share ${release.groupId}/${release.memberIndex} failed the Feldman check` };
      }
      shares.push({ groupId: release.groupId, groupIndex: release.groupIndex, memberIndex: release.memberIndex, value, key });
    } catch {
      return refuse("a release did not open for this claimant");
    }
  }
  const root = rootFromShares(envelope, shares);
  if (!root.ok) return root;
  try {
    const opened = plaintextFromRoot(envelope, root.root);
    return { ok: true, plaintext: opened.plaintext, dek: opened.dek, groups: root.groups, detail: `Claimant opened from groups ${root.groups.join(" + ")}.` };
  } catch {
    return refuse("releases verified but the file key did not open");
  }
}

/** @param {any} [pack] @param {any} [releases] @param {any} [claimantSecretKey] @param {any} [trust] */
export function recoverFromReleases(pack, releases, claimantSecretKey, trust) {
  const opened = reconstructReleases(pack, releases, claimantSecretKey, trust);
  if (!opened.ok) return opened;
  return { ok: true, plaintext: opened.plaintext, groups: opened.groups, detail: opened.detail };
}

/** @param {any} [pack] @param {any} [releases] @param {any} [claimantSecretKey] @param {any} [members] @param {any} [signer] */
export function settleLattice(pack, releases, claimantSecretKey, members, signer) {
  const opened = reconstructReleases(pack, releases, claimantSecretKey, signer?.trust);
  if (!opened.ok) return opened;
  const envelope = envelopeOf(pack);
  const epoch = envelope.epoch + 1;
  const holderKeys = hybridKeygen();
  const holder = { id: `holder-e${epoch}`, publicKey: holderKeys.publicKey, secretKey: holderKeys.secretKey, fingerprint: fingerprint(holderKeys.publicKey) };
  const signing = newSigning(epoch, signer);
  const kept = members.map(/** @param {any} [member] */ (member) => ({
    groupId: member.groupId,
    groupIndex: member.groupIndex,
    memberIndex: member.memberIndex,
    publicKey: unb64(member.publicKeyB64),
    fingerprint: fingerprint(unb64(member.publicKeyB64)),
  }));
  const recovery = dealRecovery(opened.dek, envelope.vaultId, epoch, envelope.packageDigest, kept);
  const primaryParts = [envelope.vaultId, String(epoch), envelope.packageDigest, holder.fingerprint, "primary"];
  const primary = hybridWrap(holder.publicKey, primaryParts);
  const previous = envelope.registry.map(/** @param {any} [item] */ (item) => (item.state === "ACTIVE" && (item.algorithm === DSA_ID || item.algorithm === SLH_ID || item.keyId.startsWith("holder-")) ? { ...item, state: "RETIRED" } : item));
  const registry = [
    ...previous,
    registryEntry(signing.dsaId, DSA_ID, signing.dsaPk),
    registryEntry(signing.slhId, SLH_ID, signing.slhPk),
    registryEntry(holder.id, HYBRID_ID, holder.publicKey),
  ];
  const next = finish(
    bodyFor({
      vaultId: envelope.vaultId,
      epoch,
      packageDigest: envelope.packageDigest,
      nonce: unb64(envelope.nonce),
      ciphertext: unb64(envelope.ciphertext),
      primaryWrap: {
        recipientId: holder.id,
        recipientFingerprint: holder.fingerprint,
        kemCiphertext: b64(primary.cipherText),
        salt: b64(primary.salt),
        wrappedDek: b64(wrapKey(primary.kek, opened.dek)),
      },
      recoverySalt: recovery.recoverySalt,
      wrappedDek: recovery.wrappedDek,
      keyCheck: recovery.keyCheck,
      groupCommitments: recovery.groupCommitments,
      memberCommitments: recovery.memberCommitments,
      wrappedShares: recovery.wrappedShares,
      members: publicMembers(kept),
      registry,
      previousEnvelopeDigest: digestBytes(utf8(canonical({ vaultId: envelope.vaultId, epoch: envelope.epoch, packageDigest: envelope.packageDigest }))),
    }),
    signing,
  );
  const publicPack = { type: "qv-lattice-pack@2", envelope: next };
  const holderOut = { type: "qv-lattice-holder@1", secretKeyB64: b64(holder.secretKey), publicKeyB64: b64(holder.publicKey), warning: "New holder. The previous pack still opens if someone kept it." };
  if (!assertNoSecrets(publicPack, [holder.secretKey, signing.dsaSk, signing.slhSk])) return refuse("settled pack contained a secret");
  return {
    ok: true,
    publicPack,
    holder: holderOut,
    signing: exportSigning(signing),
    detail: "New epoch. Same ciphertext and digest. Old releases do not open this pack. A kept copy of the previous pack still opens.",
  };
}

/** @param {any} [list] */
function picks(list) {
  return list.map((/** @type {any} */ [groupId, memberIndex]) => ({ groupId, memberIndex }));
}

export function rehearseLattice(plaintext = "lattice-canary") {
  const started = Date.now();
  /** @type {any} */
  const steps = [];
  const note = /** @param {any} [id] @param {any} [ok] @param {any} [detail] */ (id, ok, detail) => steps.push({ id, ok, detail });
  const hybrid = hybridSelfCheck();
  note("triple-hybrid-either-half", hybrid.ok, hybrid.ok ? "Flipping the X25519 half or the ML-KEM half does not reproduce the shared secret." : "triple hybrid failed");
  const math = feldmanSelfCheck();
  note("feldman-rejects-a-bad-share", math.ok, math.ok ? "A flipped share fails before combine. The commitment binds the secret." : "Feldman self-check failed");
  const sealed = createLattice(plaintext);
  if (!sealed.ok) {
    note("seal", false, sealed.detail);
    return { ok: false, steps };
  }
  const holderOpen = openHolder(sealed.publicPack, sealed.holder, sealed.trust);
  note("holder-opens", holderOpen.ok && holderOpen.plaintext === plaintext, holderOpen.detail ?? "");
  const oneGroup = recoverSelection(sealed.publicPack, sealed.members, picks([["devices", 1]]), sealed.trust);
  note("one-group-fails", !oneGroup.ok, oneGroup.detail ?? "");
  const oneCustodian = recoverSelection(sealed.publicPack, sealed.members, picks([["custodians", 1], ["devices", 1]]), sealed.trust);
  note("custodian-threshold-fails", !oneCustodian.ok, oneCustodian.detail ?? "");
  const deviceAndCustodians = recoverSelection(sealed.publicPack, sealed.members, picks([["devices", 2], ["custodians", 1], ["custodians", 3]]), sealed.trust);
  note("devices-plus-two-custodians", deviceAndCustodians.ok && deviceAndCustodians.plaintext === plaintext, deviceAndCustodians.detail ?? "");
  const custodiansAndOffline = recoverSelection(sealed.publicPack, sealed.members, picks([["custodians", 2], ["custodians", 3], ["offline", 1]]), sealed.trust);
  note("custodians-plus-offline", custodiansAndOffline.ok && custodiansAndOffline.plaintext === plaintext, custodiansAndOffline.detail ?? "");
  const claimant = createClaimant();
  const auth = authorizeClaimant(sealed.signing, sealed.publicPack, unb64(claimant.publicCard.publicKeyB64), sealed.trust);
  const wrong = createClaimant();
  const refused = releaseFromMember(sealed.members[0], sealed.publicPack, unb64(wrong.publicCard.publicKeyB64), auth.auth, sealed.trust);
  note("wrong-claimant-refused", auth.ok && !refused.ok, refused.detail ?? "");
  const chosen = [
    ["devices", 1],
    ["offline", 1],
  ];
  const releases = [];
  for (const [groupId, memberIndex] of chosen) {
    const member = sealed.members.find(/** @param {any} [item] */ (item) => item.groupId === groupId && item.memberIndex === memberIndex);
    const released = releaseFromMember(member, sealed.publicPack, unb64(claimant.publicCard.publicKeyB64), auth.auth, sealed.trust);
    if (!released.ok) {
      note("claimant-release", false, released.detail);
      return { ok: false, steps };
    }
    releases.push(released.release);
  }
  const claimed = recoverFromReleases(sealed.publicPack, releases, unb64(claimant.secretKeyB64), sealed.trust);
  note("claimant-opens", claimed.ok && claimed.plaintext === plaintext, claimed.detail ?? "");
  const tampered = { ...releases[0], wrappedShare: b64(randomBytes(40)) };
  const caught = recoverFromReleases(sealed.publicPack, [tampered, releases[1]], unb64(claimant.secretKeyB64), sealed.trust);
  note("tampered-release-fails", !caught.ok, caught.detail ?? "");
  const settled = settleLattice(sealed.publicPack, releases, unb64(claimant.secretKeyB64), sealed.members, sealed.signer);
  const oldStill = claimed.ok;
  const oldOnNew = settled.ok ? recoverFromReleases(settled.publicPack, releases, unb64(claimant.secretKeyB64), sealed.trust) : { ok: true };
  const newHolder = settled.ok ? openHolder(settled.publicPack, settled.holder, sealed.trust) : { ok: false, plaintext: "" };
  note(
    "settlement-keeps-digest",
    Boolean(settled.ok && oldStill && !oldOnNew.ok && newHolder.ok && newHolder.plaintext === plaintext && settled.publicPack.envelope.packageDigest === sealed.publicPack.envelope.packageDigest),
    settled.detail ?? oldOnNew.detail ?? "",
  );
  const leaked = JSON.stringify(sealed.publicPack).includes(sealed.holder.secretKeyB64);
  note("public-pack-has-no-holder-secret", !leaked, leaked ? "holder secret leaked" : "holder secret stayed off the pack");
  return { ok: steps.every(/** @param {any} [step] */ (step) => step.ok), steps, digest: sealed.publicPack?.envelope?.packageDigest ?? "", ms: Date.now() - started };
}

/** @param {any} [plaintext] */
export function sealNote(plaintext) {
  const sealed = createLattice(plaintext);
  if (!sealed.ok) return sealed;
  return {
    ok: true,
    vault: {
      type: VAULT_TYPE,
      hybridAesKey: false,
      note: "Not vault@2. hybridAesKey is not used. This file does not open an older .qvault or a qv-vault@3.",
      pack: sealed.publicPack,
    },
    holder: sealed.holder,
    members: sealed.members,
    signing: sealed.signing,
    trust: sealed.trust,
    detail: sealed.detail,
  };
}

/** @param {any} [vault] @param {any} [holder] @param {any} [trust] */
export function openNote(vault, holder, trust) {
  if (vault?.type !== VAULT_TYPE || vault.hybridAesKey !== false) return refuse("not a qv-vault@4 file");
  return openHolder(vault.pack, holder, trust);
}

/** @param {any} [vault] @param {any} [members] @param {any} [selection] @param {any} [trust] */
export function recoverNote(vault, members, selection, trust) {
  if (vault?.type !== VAULT_TYPE) return refuse("not a qv-vault@4 file");
  return recoverSelection(vault.pack, members, selection, trust);
}
