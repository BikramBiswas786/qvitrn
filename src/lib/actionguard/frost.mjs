/**
 * RFC 9591 FROST over secp256k1. Keys come from a three-party distributed key generation (FROST KeyGen:
 * Feldman-verified shares plus a Schnorr proof of knowledge of each constant term), so no single dealer
 * ever holds the group secret. The RFC 9591 trusted-dealer path stays for the Appendix E vectors.
 * Classical Schnorr. Not post-quantum. The three participants run in one tab, not on three witnessed devices.
 * A quantum break of secp256k1 breaks this quorum. It does not break ML-KEM.
 *
 * @noble/curves 1.9.1 does not export FROST. The local engine below is that
 * ciphersuite (FROST-secp256k1-SHA256-v1, SHA-256 XMD hash-to-scalar). A newer
 * noble build is used when it is present, and the two must agree.
 */
import * as curves from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, randomBytes } from "@noble/hashes/utils.js";
import { Fn, Point } from "../secp-compat.mjs";

export const FROST_DEAL = "TRUSTED_DEALER_NOT_DKG";
export const FROST_DKG = "FROST_KEYGEN_DKG";
const DEALS = [FROST_DEAL, FROST_DKG];
export const FROST_NAME = "FROST-secp256k1-SHA256-v1";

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

/** @param {number} value @param {number} length */
function i2osp(value, length) {
  const out = new Uint8Array(length);
  let left = value;
  for (let index = length - 1; index >= 0; index -= 1) {
    out[index] = left & 0xff;
    left >>>= 8;
  }
  return out;
}

/** @param {Uint8Array} left @param {Uint8Array} right */
function xorBytes(left, right) {
  const out = new Uint8Array(left.length);
  for (let index = 0; index < left.length; index += 1) out[index] = left[index] ^ right[index];
  return out;
}

/** @param {any} [message] @param {any} [dstText] @param {any} [length] */
function expandXmd(message, dstText, length) {
  const dst = te.encode(dstText);
  const dstPrime = concatBytes(dst, i2osp(dst.length, 1));
  const zpad = new Uint8Array(64);
  const b0 = sha256(concatBytes(zpad, message, i2osp(length, 2), i2osp(0, 1), dstPrime));
  const blocks = [];
  let previous = sha256(concatBytes(b0, i2osp(1, 1), dstPrime));
  blocks.push(previous);
  const count = Math.ceil(length / 32);
  for (let index = 1; index < count; index += 1) {
    previous = sha256(concatBytes(xorBytes(b0, previous), i2osp(index + 1, 1), dstPrime));
    blocks.push(previous);
  }
  return concatBytes(...blocks).slice(0, length);
}

/** @param {any} [message] @param {any} [dst] */
function hashToScalar(message, dst) {
  const width = Math.ceil((Fn.ORDER.toString(2).length + 128) / 8);
  const uniform = expandXmd(message, dst, width);
  let value = 0n;
  for (const byte of uniform) value = (value << 8n) + BigInt(byte);
  const order = Fn.ORDER;
  const rest = value % order;
  return rest >= 0n ? rest : rest + order;
}

const H1 = /** @param {any} [message] */ (message) => hashToScalar(message, `${FROST_NAME}rho`);
const H2 = /** @param {any} [message] */ (message) => hashToScalar(message, `${FROST_NAME}chal`);
const H3 = /** @param {any} [message] */ (message) => hashToScalar(message, `${FROST_NAME}nonce`);
const H4 = /** @param {any} [message] */ (message) => sha256(concatBytes(te.encode(`${FROST_NAME}msg`), message));
const H5 = /** @param {any} [message] */ (message) => sha256(concatBytes(te.encode(`${FROST_NAME}com`), message));

function randomScalar() {
  for (;;) {
    const scalar = hashToScalar(randomBytes(48), `${FROST_NAME}nonce`);
    if (!Fn.is0(scalar)) return scalar;
  }
}

/** @param {any} [index] */
function identifier(index) {
  return Array.from(Fn.toBytes(Fn.create(BigInt(index))), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @param {any} [text] */
function idNumber(text) {
  return Fn.fromBytes(unhex(text));
}

/** @param {string} text */
function unhex(text) {
  const out = new Uint8Array(text.length / 2);
  for (let index = 0; index < out.length; index += 1) out[index] = Number.parseInt(text.slice(index * 2, index * 2 + 2), 16);
  return out;
}

/** @param {any} [x] @param {any} [coeffs] */
function polyAt(x, coeffs) {
  let y = Fn.ZERO;
  let power = Fn.ONE;
  for (const coeff of coeffs) {
    y = Fn.add(y, Fn.mul(coeff, power));
    power = Fn.mul(power, x);
  }
  return y;
}

/** @param {any} [ids] @param {any} [mine] */
function lambdaAtZero(ids, mine) {
  let num = Fn.ONE;
  let den = Fn.ONE;
  for (const id of ids) {
    if (Fn.eql(id, mine)) continue;
    num = Fn.mul(num, id);
    den = Fn.mul(den, Fn.sub(id, mine));
  }
  return Fn.div(num, den);
}

/** @param {any} [groupKey] @param {any} [commitmentList] @param {any} [message] */
function groupCommitment(groupKey, commitmentList, message) {
  const rows = commitmentList.map(/** @param {any} [item] */ (item) => ({
    id: item.identifier,
    num: idNumber(item.identifier),
    hiding: Point.fromBytes(item.hiding),
    binding: Point.fromBytes(item.binding),
  }));
  rows.sort(/** @param {any} [left] @param {any} [right] */ (left, right) => (left.num < right.num ? -1 : left.num > right.num ? 1 : 0));
  const encoded = [];
  for (const row of rows) encoded.push(Fn.toBytes(row.num), row.hiding.toBytes(), row.binding.toBytes());
  const prefix = concatBytes(groupKey.toBytes(), H4(message), H5(concatBytes(...encoded)));
  /** @type {Record<string | number, any>} */
  const factors = {};
  for (const row of rows) factors[row.id] = H1(concatBytes(prefix, Fn.toBytes(row.num)));
  let combined = Point.ZERO;
  for (const row of rows) {
    if (Point.ZERO.equals(row.hiding) || Point.ZERO.equals(row.binding)) throw new Error("infinity commitment");
    combined = combined.add(row.hiding).add(row.binding.multiply(factors[row.id]));
  }
  return { combined, factors, ids: rows.map(/** @param {any} [row] */ (row) => row.num) };
}

/** @param {any} [commitment] @param {any} [publicKey] @param {any} [message] */
function challengeOf(commitment, publicKey, message) {
  return H2(concatBytes(commitment.toBytes(), publicKey.toBytes(), message));
}

/** @param {any} [message] @param {any} [commitment] @param {any} [z] @param {any} [publicKey] */
function verifyBasic(message, commitment, z, publicKey) {
  const challenge = challengeOf(commitment, publicKey, message);
  const check = Point.BASE.multiply(z).subtract(publicKey.multiply(challenge)).subtract(commitment);
  return Point.ZERO.equals(check);
}

const localFrost = {
  trustedDealer(/** @type {any} */ signers) {
    const secret = randomScalar();
    const coeffs = [secret];
    for (let index = 0; index < signers.min - 1; index += 1) coeffs.push(randomScalar());
    /** @type {Record<string | number, any>} */
    const secretShares = {};
    /** @type {Record<string | number, any>} */
    const verifyingShares = {};
    for (let index = 1; index <= signers.max; index += 1) {
      const id = identifier(index);
      const share = polyAt(idNumber(id), coeffs);
      secretShares[id] = { identifier: id, signingShare: Fn.toBytes(share) };
      verifyingShares[id] = Point.BASE.multiply(share).toBytes();
    }
    return {
      public: {
        signers: { min: signers.min, max: signers.max },
        commitments: coeffs.map((coeff) => Point.BASE.multiply(coeff).toBytes()),
        verifyingShares,
      },
      secretShares,
    };
  },
  commit(/** @type {any} */ secret) {
    const share = Fn.fromBytes(secret.signingShare);
    const hiding = H3(concatBytes(randomBytes(32), Fn.toBytes(share)));
    const binding = H3(concatBytes(randomBytes(32), Fn.toBytes(share)));
    const nonces = { hiding: Fn.toBytes(hiding), binding: Fn.toBytes(binding) };
    return {
      nonces,
      commitments: {
        identifier: secret.identifier,
        hiding: Point.BASE.multiply(hiding).toBytes(),
        binding: Point.BASE.multiply(binding).toBytes(),
      },
    };
  },
  signShare(/** @type {any} */ secret, /** @type {any} */ pub, /** @type {any} */ nonces, /** @type {any} */ commitmentList, /** @type {any} */ message) {
    if (commitmentList.length < pub.signers.min || commitmentList.length > pub.signers.max) throw new Error("wrong commitment count");
    const hiding = Fn.fromBytes(nonces.hiding);
    const binding = Fn.fromBytes(nonces.binding);
    if (Fn.is0(hiding) || Fn.is0(binding)) throw new Error("signing nonces already used");
    const groupKey = Point.fromBytes(pub.commitments[0]);
    const { factors, ids } = groupCommitment(groupKey, commitmentList, message);
    const mine = idNumber(secret.identifier);
    const lambda = lambdaAtZero(ids, mine);
    const challenge = challengeOf(groupCommitment(groupKey, commitmentList, message).combined, groupKey, message);
    const response = Fn.add(Fn.add(hiding, Fn.mul(binding, factors[secret.identifier])), Fn.mul(Fn.mul(lambda, Fn.fromBytes(secret.signingShare)), challenge));
    nonces.hiding.fill(0);
    nonces.binding.fill(0);
    return Fn.toBytes(response);
  },
  aggregate(/** @type {any} */ pub, /** @type {any} */ commitmentList, /** @type {any} */ message, /** @type {any} */ sigShares) {
    if (commitmentList.length < pub.signers.min) throw new Error("below threshold");
    const groupKey = Point.fromBytes(pub.commitments[0]);
    const { combined, ids } = groupCommitment(groupKey, commitmentList, message);
    let z = Fn.ZERO;
    for (const id of commitmentList.map(/** @param {any} [item] */ (item) => item.identifier)) z = Fn.add(z, Fn.fromBytes(sigShares[id]));
    if (!verifyBasic(message, combined, z, groupKey)) throw new Error("aggregation failed");
    if (ids.length !== commitmentList.length) throw new Error("aggregation failed");
    return concatBytes(combined.toBytes(), Fn.toBytes(z));
  },
  verify(/** @type {any} */ signature, /** @type {any} */ message, /** @type {any} */ publicKey) {
    try {
      const point = Point.fromBytes(publicKey);
      const commitment = Point.fromBytes(signature.subarray(0, signature.length - Fn.BYTES));
      const z = Fn.fromBytes(signature.subarray(signature.length - Fn.BYTES));
      return verifyBasic(message, commitment, z, point);
    } catch {
      return false;
    }
  },
};


const HPOK = /** @param {Uint8Array} message */ (message) => hashToScalar(message, `${FROST_NAME}dkg`);

/** @param {string} id @param {string} context @param {any} phi0 @param {any} R */
function pokChallenge(id, context, phi0, R) {
  return HPOK(concatBytes(unhex(id), te.encode(context), phi0.toBytes(), R.toBytes()));
}

/**
 * DKG round 1 for one participant: a random degree t-1 polynomial, its Feldman commitments, and a Schnorr proof
 * that this participant knows the constant term (blocks rogue-key choices). Keep `secret`; publish `package`.
 * @param {number} index @param {{ min: number, max: number }} signers @param {string} context
 */
export function dkgRound1(index, signers, context) {
  const id = identifier(index);
  const coeffs = [];
  for (let k = 0; k < signers.min; k += 1) coeffs.push(randomScalar());
  const commitments = coeffs.map((coeff) => Point.BASE.multiply(coeff));
  const nonce = randomScalar();
  const R = Point.BASE.multiply(nonce);
  const mu = Fn.add(nonce, Fn.mul(coeffs[0], pokChallenge(id, context, commitments[0], R)));
  return {
    secret: { identifier: id, coeffs, signers, context },
    package: { identifier: id, commitments: commitments.map((point) => point.toBytes()), proof: { R: R.toBytes(), mu: Fn.toBytes(mu) } },
  };
}

/** @param {any} pkg @param {{ min: number }} signers @param {string} context */
function checkRound1(pkg, signers, context) {
  try {
    if (!Array.isArray(pkg?.commitments) || pkg.commitments.length !== signers.min) return false;
    const phi0 = Point.fromBytes(pkg.commitments[0]);
    const R = Point.fromBytes(pkg.proof.R);
    const mu = Fn.fromBytes(pkg.proof.mu);
    const c = pokChallenge(pkg.identifier, context, phi0, R);
    return Point.BASE.multiply(mu).subtract(phi0.multiply(c)).equals(R);
  } catch {
    return false;
  }
}

/** @param {any[]} commitments @param {any} x */
function commitmentAt(commitments, x) {
  let sum = Point.ZERO;
  let power = Fn.ONE;
  for (const bytes of commitments) {
    sum = sum.add(Point.fromBytes(bytes).multiply(power));
    power = Fn.mul(power, x);
  }
  return sum;
}

/**
 * DKG round 2: check every other participant's proof of knowledge, then make one secret share for each of them.
 * @param {any} secret from dkgRound1 @param {any[]} packages all round-1 packages
 */
export function dkgRound2(secret, packages) {
  if (!Array.isArray(packages) || packages.length !== secret.signers.max) throw new Error("all round-1 packages are required");
  for (const pkg of packages) if (!checkRound1(pkg, secret.signers, secret.context)) throw new Error(`proof of knowledge refused for ${pkg?.identifier}`);
  /** @type {Record<string, Uint8Array>} */
  const shares = {};
  for (const pkg of packages) {
    if (pkg.identifier === secret.identifier) continue;
    shares[pkg.identifier] = Fn.toBytes(polyAt(idNumber(pkg.identifier), secret.coeffs));
  }
  return shares;
}

/**
 * DKG finish for one participant: check each received share against its sender's commitments, then sum.
 * Returns the same { public, secretShare } shape the signing engine uses. No participant learns the group secret.
 * @param {any} secret @param {any[]} packages @param {Record<string, Uint8Array>} received shares sent to this participant, by sender id
 */
export function dkgFinish(secret, packages, received) {
  const mine = idNumber(secret.identifier);
  let share = polyAt(mine, secret.coeffs);
  for (const pkg of packages) {
    if (pkg.identifier === secret.identifier) continue;
    const bytes = received?.[pkg.identifier];
    if (!(bytes instanceof Uint8Array)) throw new Error(`share missing from ${pkg.identifier}`);
    const value = Fn.fromBytes(bytes);
    if (!Point.BASE.multiply(value).equals(commitmentAt(pkg.commitments, mine))) throw new Error(`Feldman check refused the share from ${pkg.identifier}`);
    share = Fn.add(share, value);
  }
  const width = secret.signers.min;
  /** @type {any[]} */
  const summed = [];
  for (let k = 0; k < width; k += 1) summed.push(packages.reduce((sum, pkg) => sum.add(Point.fromBytes(pkg.commitments[k])), Point.ZERO).toBytes());
  /** @type {Record<string, Uint8Array>} */
  const verifyingShares = {};
  for (const pkg of packages) verifyingShares[pkg.identifier] = commitmentAt(summed, idNumber(pkg.identifier)).toBytes();
  if (!Point.BASE.multiply(share).equals(Point.fromBytes(verifyingShares[secret.identifier]))) throw new Error("joint share does not match the group commitments");
  secret.coeffs = [];
  return { public: { signers: secret.signers, commitments: summed, verifyingShares }, secretShare: { identifier: secret.identifier, signingShare: Fn.toBytes(share) } };
}

/**
 * Three participants run FROST KeyGen, each with its own state; only public packages and per-recipient shares
 * move between them. The result has the dealer-free key shape { public, secretShares } and is labelled FROST_KEYGEN_DKG.
 * @param {string} [context]
 */
export function dkgQuorum(context = "qv-actionguard@1") {
  const signers = { min: 2, max: 3 };
  const round1 = [1, 2, 3].map((index) => dkgRound1(index, signers, context));
  const packages = round1.map((item) => item.package);
  const outbox = round1.map((item) => dkgRound2(item.secret, packages));
  const finals = round1.map((item) => {
    /** @type {Record<string, Uint8Array>} */
    const inbox = {};
    round1.forEach((sender, at) => {
      if (sender.package.identifier !== item.package.identifier) inbox[sender.package.identifier] = outbox[at][item.package.identifier];
    });
    return dkgFinish(item.secret, packages, inbox);
  });
  const pub = finals[0].public;
  if (!finals.every((item) => equalBytes(item.public.commitments[0], pub.commitments[0]))) throw new Error("participants disagree on the group key");
  /** @type {Record<string, any>} */
  const secretShares = {};
  for (const item of finals) secretShares[item.secretShare.identifier] = item.secretShare;
  return { public: pub, secretShares, deal: FROST_DKG };
}

/** @param {Uint8Array} left @param {Uint8Array} right */
function equalBytes(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}

/** Test helper: a round-1 package whose proof of knowledge belongs to another key. @param {any} pkg @param {any} other */
export function rogueRound1(pkg, other) {
  return { ...pkg, proof: other.proof };
}

/**
 * RFC 9591 nonce_generate with caller-supplied randomness, for the Appendix E.5 vectors only.
 * Live signing uses localFrost.commit, which draws fresh randomness.
 * @param {Uint8Array} randomness 32 bytes
 * @param {Uint8Array} signingShare serialized secret share
 */
function nonceFromRandomness(randomness, signingShare) {
  return H3(concatBytes(randomness, signingShare));
}

/**
 * Hooks for the RFC 9591 test vectors: the local engine, nonce derivation, and binding factors.
 * Not used by the app.
 */
export const rfc9591 = {
  engine: localFrost,
  nonceFromRandomness,
  /** @param {Uint8Array} groupKey @param {any[]} commitmentList @param {Uint8Array} message */
  bindingFactors(groupKey, commitmentList, message) {
    return groupCommitment(Point.fromBytes(groupKey), commitmentList, message).factors;
  },
  identifier,
  nobleFrost: () => /** @type {any} */ (curves).secp256k1_FROST ?? null,
};

const nobleFrost = /** @type {any} */ (curves).secp256k1_FROST ?? null; // only in @noble/curves 2.x
const engine = nobleFrost ?? localFrost;

/** @param {any} [deal] @param {any} [message] @param {any} [ids] */
function signIds(deal, message, ids) {
  const commits = ids.map(/** @param {any} [id] */ (id) => ({ id, committed: engine.commit(deal.secretShares[id]) }));
  const commitmentList = commits.map(/** @param {any} [item] */ (item) => item.committed.commitments);
  /** @type {Record<string | number, any>} */
  const sigShares = {};
  for (const item of commits) {
    sigShares[item.id] = engine.signShare(deal.secretShares[item.id], deal.public, item.committed.nonces, commitmentList, message);
  }
  const signature = engine.aggregate(deal.public, commitmentList, message, sigShares);
  return {
    algorithm: FROST_NAME,
    rfc: "RFC 9591",
    deal: deal.deal === FROST_DKG ? FROST_DKG : FROST_DEAL,
    signers: ids.length,
    groupPublicKey: b64(deal.public.commitments[0]),
    signature: b64(signature),
    classical: true,
    postQuantum: false,
    note:
      deal.deal === FROST_DKG
        ? "secp256k1 Schnorr. Key from a three-party FROST KeyGen in this tab: no single dealer held the group secret. Not three witnessed devices. Not a post-quantum signature."
        : "secp256k1 Schnorr from a trusted dealer in this process. Not distributed key generation. Not a post-quantum signature.",
  };
}

/** Action Guard's quorum key: three-party DKG, no single dealer. */
export function dealQuorum() {
  return dkgQuorum();
}

/** The RFC 9591 trusted-dealer path, kept for comparison and the Appendix E vectors. */
export function dealQuorumTrusted() {
  return engine.trustedDealer({ min: 2, max: 3 });
}

/** @param {any} [deal] @param {any} [message] */
export function signQuorum(deal, message) {
  const bytes = typeof message === "string" ? te.encode(message) : message;
  const ids = Object.keys(deal.secretShares).slice(0, 2);
  const proof = signIds(deal, bytes, ids);
  return { ...proof, message: typeof message === "string" ? message : "" };
}

/** @param {any} [deal] @param {any} [message] @param {any} [count] */
export function quorumWithCount(deal, message, count) {
  try {
    const bytes = te.encode(message);
    const ids = Object.keys(deal.secretShares).slice(0, count);
    const proof = signIds(deal, bytes, ids);
    return { ok: true, proof: { ...proof, message } };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : "quorum failed" };
  }
}

/** @param {any} [proof] @param {any} [message] */
export function verifyQuorum(proof, message) {
  if (!proof || !DEALS.includes(proof.deal) || proof.algorithm !== FROST_NAME || proof.postQuantum !== false) return false;
  if (typeof message === "string" && proof.message !== message) return false;
  try {
    const bytes = typeof message === "string" ? te.encode(message) : message;
    return engine.verify(unb64(proof.signature), bytes, unb64(proof.groupPublicKey)) === true;
  } catch {
    return false;
  }
}

/** Signs with the local engine and, when noble is installed, checks that noble accepts it. */
export function frostEnginesAgree(message = "sha384:frost-agree") {
  const bytes = te.encode(message);
  const deal = localFrost.trustedDealer({ min: 2, max: 3 });
  const ids = Object.keys(deal.secretShares).slice(0, 2);
  const commits = ids.map((id) => ({ id, committed: localFrost.commit(deal.secretShares[id]) }));
  const commitmentList = commits.map((item) => item.committed.commitments);
  /** @type {Record<string | number, any>} */
  const sigShares = {};
  for (const item of commits) {
    sigShares[item.id] = localFrost.signShare(deal.secretShares[item.id], deal.public, item.committed.nonces, commitmentList, bytes);
  }
  const signature = localFrost.aggregate(deal.public, commitmentList, bytes, sigShares);
  const localOk = localFrost.verify(signature, bytes, deal.public.commitments[0]) === true;
  const one = ids.slice(0, 1);
  let oneRejected = false;
  try {
    const lone = one.map((id) => localFrost.commit(deal.secretShares[id]));
    localFrost.aggregate(deal.public, lone.map((item) => item.commitments), bytes, { [one[0]]: localFrost.signShare(deal.secretShares[one[0]], deal.public, lone[0].nonces, lone.map((item) => item.commitments), bytes) });
  } catch {
    oneRejected = true;
  }
  const nobleOk = nobleFrost ? nobleFrost.verify(signature, bytes, deal.public.commitments[0]) === true : true;
  return localOk && oneRejected && nobleOk;
}
