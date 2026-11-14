/**
 * qv-dkg@2
 * Three guardians each deal a 2-of-3 Pedersen-verifiable sharing of their own random scalar.
 * A guardian's joint share is the sum of the three shares at its index, with the matching sum of blinding shares.
 * Every share that is later combined is checked against the summed Pedersen commitments first, so a cheating
 * contributor is refused before combine. Pedersen commitments are hiding without any assumption: even an attacker
 * who can take discrete logs learns nothing about the file key from them. Binding rests on secp256k1.
 * The file key is SHA-384 of the joint scalar. No contribution contains it.
 * ML-DSA-65 is signed by contribution 1. SLH-DSA-SHA2-128f is signed by contribution 2.
 * One rehearsal can call both. The secret keys are not in the pack.
 * Pinning: the opener pins those two public keys in its own trust root under key-deal/ML-DSA-65 and
 * key-deal/SLH-DSA-SHA2-128f when the contributions arrive. With that trust, verifyDkg and dkgOpen refuse a pack
 * whose keys are not pinned, even if its signatures check. Without trust the result says "self-consistent only".
 * Not an audit. Not three witnessed devices. Not a mailbox.
 */
import { gcm } from "@noble/ciphers/aes.js";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { slh_dsa_sha2_128f } from "@noble/post-quantum/slh-dsa.js";
import { Fn, Point } from "../secp-compat.mjs";
import { createTrustRoot, foreignTrust, isPinned, shortOwner } from "../trust/trust.mjs";

export const DKG_TYPE = "qv-dkg@2";
export const KEY_DEAL_PURPOSE = "key-deal";
const DSA_PIN = `${KEY_DEAL_PURPOSE}/ML-DSA-65`;
const SLH_PIN = `${KEY_DEAL_PURPOSE}/SLH-DSA-SHA2-128f`;
const te = new TextEncoder();
const td = new TextDecoder();

/**
 * A refusal. Typed loosely so callers can read fields of the success shape after checking ok.
 * @param {string} detail
 * @returns {any}
 */
function fail(detail) {
  return { ok: false, detail };
}

/** @param {Uint8Array | number[]} bytes */
function b64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

/** @param {string} value */
function unb64(value) {
  const text = atob(value);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i);
  return out;
}

/**
 * @param {any} [value]
 * @returns {string}
 */
function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item)).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
    .join(",")}}`;
}

function randomScalar() {
  const order = Fn.ORDER;
  for (;;) {
    const bytes = randomBytes(32);
    let value = 0n;
    for (const byte of bytes) value = (value << 8n) + BigInt(byte);
    if (value > 0n && value < order) return value;
  }
}

/** @type {any} */
let pedersenH = null;
/** A second generator with no known discrete log relative to G: hash-and-increment to a curve point. */
function generatorH() {
  if (pedersenH) return pedersenH;
  for (let ctr = 0; ctr < 1000; ctr += 1) {
    const x = sha384(te.encode(`qv-dkg@2|pedersen-H|${ctr}`)).slice(0, 32);
    const bytes = new Uint8Array(33);
    bytes[0] = 2;
    bytes.set(x, 1);
    try {
      pedersenH = Point.fromBytes(bytes);
      return pedersenH;
    } catch {
      // not on the curve, try the next counter
    }
  }
  throw new Error("no H point");
}

/** @param {any} [point] @param {any} [scalar] */
function mulPoint(point, scalar) {
  return Fn.is0(scalar) ? Point.ZERO : point.multiply(scalar);
}

function pedersenDeal() {
  const a = [randomScalar(), randomScalar()];
  const b = [randomScalar(), randomScalar()];
  const H = generatorH();
  const at = /** @param {any} [coeffs] @param {any} [index] */ (coeffs, index) => Fn.add(coeffs[0], Fn.mul(coeffs[1], Fn.create(BigInt(index))));
  return {
    secret: a[0],
    shares: [1, 2, 3].map((index) => ({ index, value: at(a, index), blind: at(b, index) })),
    commitments: [0, 1].map((j) => Point.BASE.multiply(a[j]).add(H.multiply(b[j])).toBytes(true)),
  };
}

/** s*G + t*H must equal C0 + i*C1. * @param {any} [index]
 * @param {any} [value]
 * @param {any} [blind]
 * @param {any} [commitments]
 */
function verifyPedersen(index, value, blind, commitments) {
  let rhs = Point.ZERO;
  let power = Fn.ONE;
  const x = Fn.create(BigInt(index));
  for (const bytes of commitments) {
    rhs = rhs.add(mulPoint(Point.fromBytes(bytes), power));
    power = Fn.mul(power, x);
  }
  return mulPoint(Point.BASE, value).add(mulPoint(generatorH(), blind)).equals(rhs);
}

/** @param {any} [points] */
function lagrangeAtZero(points) {
  let acc = Fn.ZERO;
  for (let i = 0; i < points.length; i += 1) {
    let num = Fn.ONE;
    let den = Fn.ONE;
    const xi = Fn.create(BigInt(points[i].x));
    for (let j = 0; j < points.length; j += 1) {
      if (i === j) continue;
      const xj = Fn.create(BigInt(points[j].x));
      num = Fn.mul(num, xj);
      den = Fn.mul(den, Fn.sub(xj, xi));
    }
    acc = Fn.add(acc, Fn.mul(points[i].y, Fn.div(num, den)));
  }
  return acc;
}

/** @param {any} [scalar] */
function fileKey(scalar) {
  return sha384(new Uint8Array([...te.encode("qv-dkg@2|file-key|"), ...Fn.toBytes(scalar)])).slice(0, 32);
}

/** @param {any} [lists] */
function addCommitments(lists) {
  const summed = lists[0].map(/** @param {any} [bytes] */ (bytes) => Point.fromBytes(bytes));
  for (const list of lists.slice(1)) {
    list.forEach(/** @param {any} [bytes] @param {any} [index] */ (bytes, index) => {
      summed[index] = summed[index].add(Point.fromBytes(bytes));
    });
  }
  return summed.map(/** @param {any} [point] */ (point) => point.toBytes(true));
}

/** @param {any} [cards] */
function cardMap(cards) {
  if (!Array.isArray(cards) || cards.length !== 3) throw new Error("three public cards are required");
  const sorted = [...cards].sort((a, b) => a.index - b.index);
  if (sorted.map((card) => card.index).join(",") !== "1,2,3") throw new Error("cards must be indexes 1, 2, and 3");
  if (sorted.some((card) => !(card.publicKey instanceof Uint8Array))) throw new Error("card public key missing");
  return sorted;
}

/** @param {any} [index] @param {any} [cards] */
export function dkgContribute(index, cards) {
  if (![1, 2, 3].includes(index)) return fail("contribution index must be 1, 2, or 3");
  let sorted;
  try {
    sorted = cardMap(cards);
  } catch (/** @type {any} */ error) {
    return fail(error.message);
  }
  const mine = sorted.find((card) => card.index === index);
  const deal = pedersenDeal();
  const boxes = sorted.map((card) => {
    const share = deal.shares[card.index - 1];
    const body = new Uint8Array(64);
    body.set(Fn.toBytes(share.value), 0);
    body.set(Fn.toBytes(share.blind), 32);
    const digest = sha384(body);
    const wrapped = new Uint8Array(64 + digest.length);
    wrapped.set(body, 0);
    wrapped.set(digest, 64);
    const enc = ml_kem768.encapsulate(card.publicKey);
    const nonce = randomBytes(12);
    return {
      to: card.index,
      kem: b64(enc.cipherText),
      nonce: b64(nonce),
      cipher: b64(gcm(enc.sharedSecret, nonce).encrypt(wrapped)),
      shareHash: bytesToHex(digest),
    };
  });
  /** @type {{ index: number, ownShares: any[], dsaPk?: Uint8Array, dsaSk?: Uint8Array, slhPk?: Uint8Array, slhSk?: Uint8Array }} */
  const local = { index, ownShares: deal.shares.map((share) => ({ x: share.index, y: share.value, blind: share.blind })) };
  if (index === 1) {
    const dsa = ml_dsa65.keygen();
    local.dsaPk = dsa.publicKey;
    local.dsaSk = dsa.secretKey;
  }
  if (index === 2) {
    const slh = slh_dsa_sha2_128f.keygen();
    local.slhPk = slh.publicKey;
    local.slhSk = slh.secretKey;
  }
  const contribution = {
    type: "qv-dkg-contrib@1",
    index,
    commitments: deal.commitments.map((item) => b64(item)),
    boxes,
    dsaPk: local.dsaPk ? b64(local.dsaPk) : null,
    slhPk: local.slhPk ? b64(local.slhPk) : null,
  };
  if (JSON.stringify(contribution).includes(b64(Fn.toBytes(deal.secret)))) return fail("contribution published the secret");
  return { ok: true, contribution, local, self: mine.publicKey };
}

/** @param {any} [local] @param {any} [contributions] @param {any} [secretKey] */
export function dkgJoint(local, contributions, secretKey) {
  if (!local || !Array.isArray(contributions) || contributions.length !== 3) return fail("three contributions are required");
  const parts = [];
  const checks = [];
  for (const contribution of contributions) {
    const box = contribution?.boxes?.find(/** @param {any} [item] */ (item) => item.to === local.index);
    if (!box) return fail("a contribution has no box for this guardian");
    let wrapped;
    try {
      const shared = ml_kem768.decapsulate(unb64(box.kem), secretKey);
      wrapped = gcm(shared, unb64(box.nonce)).decrypt(unb64(box.cipher));
    } catch {
      return fail("contribution box did not open");
    }
    if (wrapped.length !== 64 + 48) return fail("contribution box length");
    const body = wrapped.subarray(0, 64);
    const digest = sha384(body);
    if (bytesToHex(digest) !== box.shareHash || !equal(digest, wrapped.subarray(64))) return fail("contribution hash refused");
    const commitments = contribution.commitments.map(/** @param {any} [item] */ (item) => unb64(item));
    let value;
    let blind;
    try {
      value = Fn.fromBytes(body.subarray(0, 32));
      blind = Fn.fromBytes(body.subarray(32));
    } catch {
      return fail("Pedersen check refused this share");
    }
    if (!verifyPedersen(local.index, value, blind, commitments)) return fail("Pedersen check refused this share");
    parts.push(value);
    checks.push(blind);
  }
  const jointValue = parts.reduce((sum, value) => Fn.add(sum, value), Fn.ZERO);
  const jointBlind = checks.reduce((sum, value) => Fn.add(sum, value), Fn.ZERO);
  const commitments = addCommitments(contributions.map((item) => item.commitments.map(/** @param {any} [value] */ (value) => unb64(value))));
  if (!verifyPedersen(local.index, jointValue, jointBlind, commitments)) return fail("joint Pedersen check failed");
  const jointShare = Fn.toBytes(jointValue);
  return { ok: true, index: local.index, jointShare, jointBlind, shareHash: bytesToHex(sha384(jointShare)) };
}

/** @param {Uint8Array} left @param {Uint8Array} right */
function equal(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}

/** Check each joint share against the summed commitments, then combine exactly those shares. * @param {any} [joints]
 * @param {any} [commitments]
 */
function combineVerified(joints, commitments) {
  const used = [];
  for (const joint of joints) {
    if (!(joint?.jointShare instanceof Uint8Array) || joint.jointShare.length !== 32 || joint.jointBlind == null) return fail("joint share refused");
    let value;
    try {
      value = Fn.fromBytes(joint.jointShare);
    } catch {
      return fail("joint share refused");
    }
    if (!verifyPedersen(joint.index, value, joint.jointBlind, commitments)) return fail("Pedersen check refused this share");
    used.push({ x: joint.index, y: value });
  }
  if (new Set(used.map((item) => item.x)).size < 2) return fail("threshold is 2");
  return { ok: true, dek: fileKey(lagrangeAtZero(used)) };
}

/** @param {any} [plaintext] @param {any} [joints] @param {any} [contributions] @param {any} [shareHashes] */
export async function dkgBody(plaintext, joints, contributions, shareHashes) {
  if (typeof plaintext !== "string" || plaintext.length < 8 || plaintext.length > 2000) return fail("plaintext must be 8 to 2000 characters");
  // The sealer gets two joint shares (the threshold) plus the public share hashes of all three; it never needs a third share.
  if (!Array.isArray(joints) || joints.length !== 2 || !Array.isArray(contributions) || contributions.length !== 3) return fail("two joint shares and three contributions are required");
  if (!Array.isArray(shareHashes) || shareHashes.length !== 3) return fail("three public share hashes are required");
  const commitments = addCommitments(contributions.map((item) => item.commitments.map(/** @param {any} [value] */ (value) => unb64(value))));
  const combined = combineVerified(joints, commitments);
  if (!combined.ok) return combined;
  const dek = combined.dek;
  const nonce = randomBytes(12);
  const cipher = gcm(dek, nonce).encrypt(te.encode(plaintext));
  const dsa = contributions.find((item) => item.index === 1);
  const slh = contributions.find((item) => item.index === 2);
  if (!dsa?.dsaPk || !slh?.slhPk) return fail("signer public keys missing");
  dek.fill(0);
  return {
    ok: true,
    body: {
      type: DKG_TYPE,
      environment: "synthetic",
      deal: "THREE_CONTRIBUTION_DKG",
      commitment: "pedersen-secp256k1",
      commitmentNote: "Pedersen commitments hide the file key without any assumption. Every combined share is checked against them first. Binding rests on secp256k1.",
      threshold: { t: 2, n: 3 },
      nonce: b64(nonce),
      cipher: b64(cipher),
      noteDigest: bytesToHex(sha384(te.encode(plaintext))),
      commitments: commitments.map(/** @param {any} [item] */ (item) => b64(item)),
      shareHashes: shareHashes
        .slice()
        .sort((a, b) => a.index - b.index)
        .map((item) => ({ index: item.index, shareHash: item.shareHash })),
      dsaPk: dsa.dsaPk,
      slhPk: slh.slhPk,
      limits: ["not an audit", "not three witnessed devices", "not a mailbox", "the sealing step holds two joint shares and the file key briefly, in one process"],
    },
  };
}

/** @param {any} [body] @param {any} [local] */
export function signDkgMl(body, local) {
  if (!local?.dsaSk) return fail("contribution 1 holds the ML-DSA key");
  const bytes = te.encode(canonical(body));
  return { ok: true, algorithm: "ML-DSA-65", value: b64(ml_dsa65.sign(bytes, local.dsaSk)) };
}

/** @param {any} [body] @param {any} [local] */
export function signDkgSlh(body, local) {
  if (!local?.slhSk) return fail("contribution 2 holds the SLH-DSA key");
  const bytes = te.encode(canonical(body));
  return { ok: true, algorithm: "SLH-DSA-SHA2-128f", value: b64(slh_dsa_sha2_128f.sign(bytes, local.slhSk)) };
}

/** @param {any} [body] @param {any} [ml] @param {any} [slh] */
export function finishDkg(body, ml, slh) {
  if (!ml?.value || !slh?.value) return fail("both contribution signatures are required");
  const pack = { type: DKG_TYPE, body, signatures: { mlDsa65: ml, slhDsa: slh } };
  const verdict = verifyDkg(pack);
  if (!verdict.ok) return verdict;
  if (/dsaSk|slhSk|jointShare/.test(JSON.stringify(pack))) return fail("pack published a secret");
  return { ok: true, pack };
}

/**
 * The opener's trust root for one key deal: pins contribution 1's ML-DSA key and contribution 2's SLH-DSA key,
 * read from the contribution files when they arrive. Keep `trust` (or its owner fingerprint); never take keys from a pack.
 * @param {any} [contributions]
 */
export function pinKeyDeal(contributions) {
  const dsa = Array.isArray(contributions) ? contributions.find((item) => item?.index === 1) : null;
  const slh = Array.isArray(contributions) ? contributions.find((item) => item?.index === 2) : null;
  if (!dsa?.dsaPk || !slh?.slhPk) return fail("contribution signer keys missing");
  const made = createTrustRoot("key deal signers", [
    { purpose: DSA_PIN, algorithm: "ML-DSA-65", publicKey: unb64(dsa.dsaPk) },
    { purpose: SLH_PIN, algorithm: "SLH-DSA-SHA2-128f", publicKey: unb64(slh.slhPk) },
  ]);
  return { ok: true, trust: made.trust };
}

/**
 * Signatures must check. With `trust`, both signer keys must also be pinned there for the key deal.
 * @param {any} [pack] @param {any} [trust]
 */
export function verifyDkg(pack, trust) {
  if (!pack || pack.type !== DKG_TYPE || !pack.body) return fail("not a qv-dkg@1 pack");
  const bytes = te.encode(canonical(pack.body));
  let dsaOk = false;
  let slhOk = false;
  try {
    dsaOk = ml_dsa65.verify(unb64(pack.signatures?.mlDsa65?.value), bytes, unb64(pack.body.dsaPk));
    slhOk = slh_dsa_sha2_128f.verify(unb64(pack.signatures?.slhDsa?.value), bytes, unb64(pack.body.slhPk));
  } catch {
    return fail("signature bytes refused");
  }
  if (!dsaOk || !slhOk) return fail("a contribution signature did not verify");
  if (!trust) return { ok: true, pinned: false, assurance: "self-consistent only", detail: "Signatures check against keys carried in the pack. Nothing outside the pack pins them." };
  let pinned = false;
  try {
    pinned = isPinned(trust, DSA_PIN, unb64(pack.body.dsaPk)) && isPinned(trust, SLH_PIN, unb64(pack.body.slhPk));
  } catch {
    pinned = false;
  }
  if (!pinned) return fail("key-deal signer keys are not pinned in your trust root");
  return { ok: true, pinned: true, assurance: "pinned", detail: `Signer keys pinned by trust root ${shortOwner(trust)}.` };
}

/** @param {any} [pack] @param {any} [joints] @param {any} [trust] */
export async function dkgOpen(pack, joints, trust) {
  const verdict = verifyDkg(pack, trust);
  if (!verdict.ok) return verdict;
  if (!Array.isArray(joints) || joints.length < 2) return fail("threshold is 2");
  for (const joint of joints.slice(0, 2)) {
    if (!joint?.jointShare || joint.jointShare.length !== 32) return fail("joint share refused");
    const listed = pack.body.shareHashes.find(/** @param {any} [item] */ (item) => item.index === joint.index);
    if (!listed || listed.shareHash !== bytesToHex(sha384(joint.jointShare))) return fail("joint share hash refused");
  }
  const combined = combineVerified(joints.slice(0, 2), pack.body.commitments.map(/** @param {any} [item] */ (item) => unb64(item)));
  if (!combined.ok) return combined;
  let plain = "";
  try {
    const dek = combined.dek;
    plain = td.decode(gcm(dek, unb64(pack.body.nonce)).decrypt(unb64(pack.body.cipher)));
    dek.fill(0);
  } catch {
    return fail("shares did not open the file");
  }
  if (bytesToHex(sha384(te.encode(plain))) !== pack.body.noteDigest) return fail("file digest moved");
  const signer = verdict.pinned ? `Signers pinned by trust root ${shortOwner(trust)}.` : "Signers self-consistent only (no trust root given).";
  return { ok: true, plaintext: plain, pinned: Boolean(verdict.pinned), detail: `Opened from two joint shares. Neither contribution was the file key. ${signer}` };
}

/**
 * Test helper: the same body re-signed by fresh keys that the pack now carries. Its signatures check.
 * @param {any} [pack]
 */
export function reSignedDkg(pack) {
  const dsa = ml_dsa65.keygen();
  const slh = slh_dsa_sha2_128f.keygen();
  const body = { ...pack.body, dsaPk: b64(dsa.publicKey), slhPk: b64(slh.publicKey) };
  const bytes = te.encode(canonical(body));
  return {
    type: DKG_TYPE,
    body,
    signatures: { mlDsa65: { algorithm: "ML-DSA-65", value: b64(ml_dsa65.sign(bytes, dsa.secretKey)) }, slhDsa: { algorithm: "SLH-DSA-SHA2-128f", value: b64(slh_dsa_sha2_128f.sign(bytes, slh.secretKey)) } },
  };
}

/** Test helper: a contribution whose box for guardian 1 carries a random value share and the honest blinding share. * @param {any} [contribution]
 * @param {any} [guardianOnePublicKey]
 */
export function cheatingContribution(contribution, guardianOnePublicKey) {
  const evil = structuredClone(contribution);
  const box = evil.boxes.find(/** @param {any} [item] */ (item) => item.to === 1);
  const forged = new Uint8Array(64);
  forged.set(Fn.toBytes(randomScalar()), 0);
  forged.set(Fn.toBytes(randomScalar()), 32);
  const digest = sha384(forged);
  const wrapped = new Uint8Array(112);
  wrapped.set(forged, 0);
  wrapped.set(digest, 64);
  const enc = ml_kem768.encapsulate(guardianOnePublicKey);
  const nonce = randomBytes(12);
  Object.assign(box, { kem: b64(enc.cipherText), nonce: b64(nonce), cipher: b64(gcm(enc.sharedSecret, nonce).encrypt(wrapped)), shareHash: bytesToHex(digest) });
  return evil;
}

export async function rehearseDkg(plaintext = "dkg-canary-kappa-9") {
  const started = Date.now();
  /** @type {any} */
  const steps = [];
  const push = /** @param {any} [id] @param {any} [ok] @param {any} [detail] */ (id, ok, detail) => steps.push({ id, ok: Boolean(ok), detail });
  const holders = [1, 2, 3].map((index) => {
    const keys = ml_kem768.keygen();
    return { index, publicKey: keys.publicKey, secretKey: keys.secretKey };
  });
  const cards = holders.map((item) => ({ index: item.index, publicKey: item.publicKey }));
  const made = holders.map((item) => dkgContribute(item.index, cards));
  push("three-contributions", made.every((item) => item.ok), "Each index dealt its own secret. The pack is not dealt yet.");
  const joints = made.map((item, index) => dkgJoint(item.local, made.map((entry) => entry.contribution), holders[index].secretKey));
  push("feldman-before-combine", joints.every((item) => item.ok), joints.find((item) => !item.ok)?.detail || "Each guardian checked every share against the Pedersen commitments before adding them.");
  const cheat = cheatingContribution(made[1].contribution, holders[0].publicKey);
  const cheated = dkgJoint(made[0].local, [made[0].contribution, cheat, made[2].contribution], holders[0].secretKey);
  push("cheating-contributor-refused", !cheated.ok && cheated.detail === "Pedersen check refused this share", cheated.detail || "a cheating contributor was accepted");
  const wire = JSON.parse(JSON.stringify(made.map((item) => item.contribution)));
  const wired = made.map((item, index) => dkgJoint(item.local, wire, holders[index].secretKey));
  push("file-separated-contributions", wired.every((item) => item.ok) && wire.every(/** @param {any} [item] */ (item) => !JSON.stringify(item).includes("dsaSk")), "Contributions were serialized as files and still checked. Not three witnessed devices.");
  const badLocal = { ...made[0].local, index: 1 };
  const tampered = made.map((item) => item.contribution);
  const broken = { ...tampered[1], boxes: tampered[1].boxes.map(/** @param {any} [box] */ (box) => (box.to === 1 ? { ...box, shareHash: "00" } : box)) };
  const refused = dkgJoint(badLocal, [tampered[0], broken, tampered[2]], holders[0].secretKey);
  push("bad-box-refused", !refused.ok, refused.detail || "tampered box was accepted");
  const hashes = joints.map((item) => ({ index: item.index, shareHash: item.shareHash }));
  const drafted = await dkgBody(plaintext, [joints[0], joints[1]], made.map((item) => item.contribution), hashes);
  const ml = drafted.ok ? signDkgMl(drafted.body, made[0].local) : fail("no body");
  const slh = drafted.ok ? signDkgSlh(drafted.body, made[1].local) : fail("no body");
  const wrongSigner = drafted.ok ? signDkgMl(drafted.body, made[1].local) : fail("no body");
  push("split-signers", ml.ok && slh.ok && !wrongSigner.ok, "ML-DSA is contribution 1. SLH-DSA is contribution 2. Contribution 2 cannot mint the ML-DSA signature.");
  const packed = drafted.ok ? finishDkg(drafted.body, ml, slh) : drafted;
  const pinnedBy = pinKeyDeal(made.map((item) => item.contribution));
  const trust = pinnedBy.ok ? pinnedBy.trust : null;
  const opened = packed.ok && trust ? await dkgOpen(packed.pack, [joints[0], joints[2]], trust) : packed;
  push("two-shares-open", opened.ok && opened.plaintext === plaintext && opened.pinned === true, opened.detail || "open failed");
  const forged = packed.ok ? reSignedDkg(packed.pack) : null;
  const forgedLoose = forged ? verifyDkg(forged) : fail("no pack");
  const forgedPinned = forged && trust ? await dkgOpen(forged, [joints[0], joints[2]], trust) : fail("no pack");
  push(
    "unpinned-signers-refused",
    forgedLoose.ok && forgedLoose.assurance === "self-consistent only" && !forgedPinned.ok && forgedPinned.detail === "key-deal signer keys are not pinned in your trust root",
    "A pack re-signed with other keys checks only as self-consistent; with the opener's trust root it is refused.",
  );
  const otherOwner = packed.ok ? verifyDkg(packed.pack, foreignTrust()) : fail("no pack");
  push("other-trust-root-refused", !otherOwner.ok, otherOwner.detail || "another owner's trust root was accepted");
  const ownOnly = packed.ok
    ? await dkgOpen(packed.pack, made[0].local.ownShares.slice(0, 2).map(/** @param {any} [share] */ (share) => ({ index: share.x, jointShare: Fn.toBytes(share.y), jointBlind: share.blind })))
    : fail("no pack");
  push("one-contribution-is-not-the-file", !ownOnly.ok, ownOnly.detail || "One contribution opened the file.");
  const one = packed.ok ? await dkgOpen(packed.pack, [joints[1]]) : fail("no pack");
  push("one-share-refused", !one.ok && one.detail === "threshold is 2", one.detail || "one share opened");
  const flipped = new Uint8Array(joints[0].jointShare);
  flipped[0] ^= 0xff;
  const damaged = packed.ok ? await dkgOpen(packed.pack, [{ ...joints[0], jointShare: flipped }, joints[1]]) : fail("no pack");
  push("flipped-share-refused", !damaged.ok && damaged.detail === "joint share hash refused", damaged.detail || "flipped share opened");
  const published = packed.ok ? JSON.stringify(packed.pack) : "";
  push("pack-hides-file", packed.ok && !published.includes(plaintext) && !published.includes("dsaSk"), "The pack has ciphertext and check commitments, not the file and not a signing secret.");
  const ok = steps.every(/** @param {any} [step] */ (step) => step.ok);
  return {
    ok,
    steps,
    ms: Date.now() - started,
    status: ok
      ? "DKG: 3 contributions, every combined share checked against Pedersen commitments, a cheating contributor refused, file opened from two joint shares, signer keys pinned in the opener's trust root and re-signed packs refused. Not an audit. Not three devices."
      : "DKG rehearsal failed closed.",
  };
}
