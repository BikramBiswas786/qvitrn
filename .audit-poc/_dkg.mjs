/**
 * qv-dkg@1
 * Three guardians each deal a 2-of-3 share of their own random 32 bytes.
 * A guardian's joint share is the byte-wise XOR of the three shares at that index.
 * Any two joint shares reconstruct the XOR of the three secrets. No contribution contains it.
 * Feldman (secp256k1) checks a separate scalar. The file key is not that scalar, so g^check does not reveal the file.
 * ML-DSA-65 is signed by contribution 1. SLH-DSA-SHA2-128f is signed by contribution 2.
 * One rehearsal can call both. The secret keys are not in the pack.
 * Not an audit. Not three witnessed devices. Not a mailbox.
 */
import { gcm } from "@noble/ciphers/aes.js";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { slh_dsa_sha2_128f } from "@noble/post-quantum/slh-dsa.js";
import { Fn, Point } from "../src/lib/secp-compat.mjs";

export const DKG_TYPE = "qv-dkg@1";
const te = new TextEncoder();
const td = new TextDecoder();

function fail(detail) {
  return { ok: false, detail };
}

function b64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function unb64(value) {
  const text = atob(value);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i);
  return out;
}

function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item)).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
    .join(",")}}`;
}

function xtime(value) {
  const shifted = value << 1;
  return (shifted & 0x100 ? shifted ^ 0x11b : shifted) & 0xff;
}

function mul(left, right) {
  let result = 0;
  let a = left;
  let b = right;
  for (let i = 0; i < 8; i += 1) {
    if (b & 1) result ^= a;
    a = xtime(a);
    b >>= 1;
  }
  return result;
}

function inv(value) {
  if (value === 0) throw new Error("no inverse");
  let result = 1;
  let base = value;
  let exp = 254;
  while (exp > 0) {
    if (exp & 1) result = mul(result, base);
    base = mul(base, base);
    exp >>= 1;
  }
  return result;
}

function splitFixed(secret) {
  const shares = [1, 2, 3].map((x) => ({ x, y: new Uint8Array(secret.length) }));
  for (let i = 0; i < secret.length; i += 1) {
    const coeff = randomBytes(1)[0];
    for (const share of shares) {
      share.y[i] = secret[i] ^ mul(coeff, share.x);
    }
  }
  return shares;
}

function combineFixed(shares) {
  if (shares.length < 2) throw new Error("threshold is 2");
  const secret = new Uint8Array(shares[0].y.length);
  for (let pos = 0; pos < secret.length; pos += 1) {
    let acc = 0;
    for (let i = 0; i < shares.length; i += 1) {
      let lam = 1;
      for (let j = 0; j < shares.length; j += 1) {
        if (i === j) continue;
        lam = mul(lam, mul(shares[j].x, inv(shares[i].x ^ shares[j].x)));
      }
      acc ^= mul(shares[i].y[pos], lam);
    }
    secret[pos] = acc;
  }
  return secret;
}

function xor(parts) {
  const out = new Uint8Array(parts[0].length);
  for (const part of parts) {
    if (part.length !== out.length) throw new Error("share length");
    for (let i = 0; i < out.length; i += 1) out[i] ^= part[i];
  }
  return out;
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

function feldmanDeal() {
  const secret = randomScalar();
  const coeff = randomScalar();
  const shares = [1, 2, 3].map((index) => ({ index, value: Fn.add(secret, Fn.mul(coeff, Fn.create(BigInt(index)))) }));
  return {
    shares,
    commitments: [Point.BASE.multiply(secret).toBytes(true), Point.BASE.multiply(coeff).toBytes(true)],
  };
}

function verifyFeldman(index, value, commitments) {
  let rhs = Point.ZERO;
  let power = Fn.ONE;
  const x = Fn.create(BigInt(index));
  for (const bytes of commitments) {
    if (!Fn.is0(power)) rhs = rhs.add(Point.fromBytes(bytes).multiply(power));
    power = Fn.mul(power, x);
  }
  if (Fn.is0(value)) return rhs.equals(Point.ZERO);
  return Point.BASE.multiply(value).equals(rhs);
}

function addCommitments(lists) {
  const summed = lists[0].map((bytes) => Point.fromBytes(bytes));
  for (const list of lists.slice(1)) {
    list.forEach((bytes, index) => {
      summed[index] = summed[index].add(Point.fromBytes(bytes));
    });
  }
  return summed.map((point) => point.toBytes(true));
}

function cardMap(cards) {
  if (!Array.isArray(cards) || cards.length !== 3) throw new Error("three public cards are required");
  const sorted = [...cards].sort((a, b) => a.index - b.index);
  if (sorted.map((card) => card.index).join(",") !== "1,2,3") throw new Error("cards must be indexes 1, 2, and 3");
  if (sorted.some((card) => !(card.publicKey instanceof Uint8Array))) throw new Error("card public key missing");
  return sorted;
}

export function dkgContribute(index, cards) {
  if (![1, 2, 3].includes(index)) return fail("contribution index must be 1, 2, or 3");
  let sorted;
  try {
    sorted = cardMap(cards);
  } catch (error) {
    return fail(error.message);
  }
  const mine = sorted.find((card) => card.index === index);
  const secret = randomBytes(32);
  const shares = splitFixed(secret);
  const check = feldmanDeal();
  const boxes = sorted.map((card) => {
    const y = shares[card.index - 1].y;
    const scalar = Fn.toBytes(check.shares[card.index - 1].value);
    const body = new Uint8Array(64);
    body.set(y, 0);
    body.set(scalar, 32);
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
  const local = { index, jointParts: shares.map((share) => share.y), check: check.shares.map((share) => share.value) };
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
    commitments: check.commitments.map((item) => b64(item)),
    boxes,
    dsaPk: local.dsaPk ? b64(local.dsaPk) : null,
    slhPk: local.slhPk ? b64(local.slhPk) : null,
  };
  if (JSON.stringify(contribution).includes(b64(secret))) return fail("contribution published the secret");
  return { ok: true, contribution, local, self: mine.publicKey };
}

export function dkgJoint(local, contributions, secretKey) {
  if (!local || !Array.isArray(contributions) || contributions.length !== 3) return fail("three contributions are required");
  const parts = [];
  const checks = [];
  for (const contribution of contributions) {
    const box = contribution?.boxes?.find((item) => item.to === local.index);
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
    const commitments = contribution.commitments.map((item) => unb64(item));
    const scalar = Fn.fromBytes(body.subarray(32));
    if (!verifyFeldman(local.index, scalar, commitments)) return fail("Feldman check refused this share");
    parts.push(body.subarray(0, 32));
    checks.push(scalar);
  }
  const jointShare = xor(parts);
  const jointFeldman = checks.reduce((sum, value) => Fn.add(sum, value), Fn.ZERO);
  const commitments = addCommitments(contributions.map((item) => item.commitments.map((value) => unb64(value))));
  if (!verifyFeldman(local.index, jointFeldman, commitments)) return fail("joint Feldman check failed");
  return { ok: true, index: local.index, jointShare, jointFeldman, shareHash: bytesToHex(sha384(jointShare)) };
}

function equal(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}

export async function dkgBody(plaintext, joints, contributions) {
  if (typeof plaintext !== "string" || plaintext.length < 8 || plaintext.length > 2000) return fail("plaintext must be 8 to 2000 characters");
  if (!Array.isArray(joints) || joints.length !== 3 || !Array.isArray(contributions) || contributions.length !== 3) return fail("three joints are required to publish hashes");
  const pair = joints.slice(0, 2).map((joint) => ({ x: joint.index, y: joint.jointShare }));
  const dek = combineFixed(pair);
  const nonce = randomBytes(12);
  const cipher = gcm(dek, nonce).encrypt(te.encode(plaintext));
  const commitments = addCommitments(contributions.map((item) => item.commitments.map((value) => unb64(value))));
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
      feldman: "secp256k1-check-share",
      feldmanNote: "The Feldman secret is not the file key. The public commitment does not open the file.",
      threshold: { t: 2, n: 3 },
      nonce: b64(nonce),
      cipher: b64(cipher),
      noteDigest: bytesToHex(sha384(te.encode(plaintext))),
      commitments: commitments.map((item) => b64(item)),
      shareHashes: joints
        .slice()
        .sort((a, b) => a.index - b.index)
        .map((joint) => ({ index: joint.index, shareHash: joint.shareHash })),
      dsaPk: dsa.dsaPk,
      slhPk: slh.slhPk,
      limits: ["not an audit", "not three witnessed devices", "not a mailbox"],
    },
  };
}

export function signDkgMl(body, local) {
  if (!local?.dsaSk) return fail("contribution 1 holds the ML-DSA key");
  const bytes = te.encode(canonical(body));
  return { ok: true, algorithm: "ML-DSA-65", value: b64(ml_dsa65.sign(bytes, local.dsaSk)) };
}

export function signDkgSlh(body, local) {
  if (!local?.slhSk) return fail("contribution 2 holds the SLH-DSA key");
  const bytes = te.encode(canonical(body));
  return { ok: true, algorithm: "SLH-DSA-SHA2-128f", value: b64(slh_dsa_sha2_128f.sign(bytes, local.slhSk)) };
}

export function finishDkg(body, ml, slh) {
  if (!ml?.value || !slh?.value) return fail("both contribution signatures are required");
  const pack = { type: DKG_TYPE, body, signatures: { mlDsa65: ml, slhDsa: slh } };
  const verdict = verifyDkg(pack);
  if (!verdict.ok) return verdict;
  if (/dsaSk|slhSk|jointShare/.test(JSON.stringify(pack))) return fail("pack published a secret");
  return { ok: true, pack };
}

export function verifyDkg(pack) {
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
  return { ok: true };
}

export async function dkgOpen(pack, joints) {
  const verdict = verifyDkg(pack);
  if (!verdict.ok) return verdict;
  if (!Array.isArray(joints) || joints.length < 2) return fail("threshold is 2");
  const used = [];
  for (const joint of joints.slice(0, 2)) {
    if (!joint?.jointShare || joint.jointShare.length !== 32) return fail("joint share refused");
    const listed = pack.body.shareHashes.find((item) => item.index === joint.index);
    if (!listed || listed.shareHash !== bytesToHex(sha384(joint.jointShare))) return fail("joint share hash refused");
    const commitments = pack.body.commitments.map((item) => unb64(item));
    if (!joint.jointFeldman || !verifyFeldman(joint.index, joint.jointFeldman, commitments)) return fail("Feldman check refused this share");
    used.push({ x: joint.index, y: joint.jointShare });
  }
  if (new Set(used.map((item) => item.x)).size < 2) return fail("threshold is 2");
  let plain = "";
  try {
    const dek = combineFixed(used);
    plain = td.decode(gcm(dek, unb64(pack.body.nonce)).decrypt(unb64(pack.body.cipher)));
    dek.fill(0);
  } catch {
    return fail("shares did not open the file");
  }
  if (bytesToHex(sha384(te.encode(plain))) !== pack.body.noteDigest) return fail("file digest moved");
  return { ok: true, plaintext: plain, detail: "Opened from two joint shares. Neither contribution was the file key." };
}

export async function rehearseDkg(plaintext = "dkg-canary-kappa-9") {
  const started = Date.now();
  const steps = [];
  const push = (id, ok, detail) => steps.push({ id, ok: Boolean(ok), detail });
  const holders = [1, 2, 3].map((index) => {
    const keys = ml_kem768.keygen();
    return { index, publicKey: keys.publicKey, secretKey: keys.secretKey };
  });
  const cards = holders.map((item) => ({ index: item.index, publicKey: item.publicKey }));
  const made = holders.map((item) => dkgContribute(item.index, cards));
  push("three-contributions", made.every((item) => item.ok), "Each index dealt its own secret. The pack is not dealt yet.");
  const jointKey = xor(made.map((item) => combineFixed(item.local.jointParts.map((y, index) => ({ x: index + 1, y })))));
  const own = combineFixed(made[0].local.jointParts.map((y, index) => ({ x: index + 1, y })));
  push("one-contribution-is-not-the-file", own.length === 32 && !equal(own, jointKey), "One contribution reconstructs only its own random, not the joint file key.");
  const joints = made.map((item, index) => dkgJoint(item.local, made.map((entry) => entry.contribution), holders[index].secretKey));
  push("feldman-before-combine", joints.every((item) => item.ok), joints.find((item) => !item.ok)?.detail || "Each guardian checked Feldman before the shares were added.");
  const wire = JSON.parse(JSON.stringify(made.map((item) => item.contribution)));
  const wired = made.map((item, index) => dkgJoint(item.local, wire, holders[index].secretKey));
  push("file-separated-contributions", wired.every((item) => item.ok) && wire.every((item) => !JSON.stringify(item).includes("dsaSk")), "Contributions were serialized as files and still checked. Not three witnessed devices.");
  const badLocal = { ...made[0].local, index: 1 };
  const tampered = made.map((item) => item.contribution);
  const broken = { ...tampered[1], boxes: tampered[1].boxes.map((box) => (box.to === 1 ? { ...box, shareHash: "00" } : box)) };
  const refused = dkgJoint(badLocal, [tampered[0], broken, tampered[2]], holders[0].secretKey);
  push("bad-box-refused", !refused.ok, refused.detail || "tampered box was accepted");
  const drafted = await dkgBody(plaintext, joints, made.map((item) => item.contribution));
  const ml = drafted.ok ? signDkgMl(drafted.body, made[0].local) : fail("no body");
  const slh = drafted.ok ? signDkgSlh(drafted.body, made[1].local) : fail("no body");
  const wrongSigner = drafted.ok ? signDkgMl(drafted.body, made[1].local) : fail("no body");
  push("split-signers", ml.ok && slh.ok && !wrongSigner.ok, "ML-DSA is contribution 1. SLH-DSA is contribution 2. Contribution 2 cannot mint the ML-DSA signature.");
  const packed = drafted.ok ? finishDkg(drafted.body, ml, slh) : drafted;
  const opened = packed.ok ? await dkgOpen(packed.pack, [joints[0], joints[2]]) : packed;
  push("two-shares-open", opened.ok && opened.plaintext === plaintext, opened.detail || "open failed");
  const one = packed.ok ? await dkgOpen(packed.pack, [joints[1]]) : fail("no pack");
  push("one-share-refused", !one.ok && one.detail === "threshold is 2", one.detail || "one share opened");
  const flipped = new Uint8Array(joints[0].jointShare);
  flipped[0] ^= 0xff;
  const damaged = packed.ok ? await dkgOpen(packed.pack, [{ ...joints[0], jointShare: flipped }, joints[1]]) : fail("no pack");
  push("flipped-share-refused", !damaged.ok && damaged.detail === "joint share hash refused", damaged.detail || "flipped share opened");
  const published = packed.ok ? JSON.stringify(packed.pack) : "";
  push("pack-hides-file", packed.ok && !published.includes(plaintext) && !published.includes("dsaSk"), "The pack has ciphertext and check commitments, not the file and not a signing secret.");
  const ok = steps.every((step) => step.ok);
  return {
    ok,
    steps,
    ms: Date.now() - started,
    status: ok
      ? "DKG: 3 contributions, Feldman check shares, file opened from two joint shares. Not an audit. Not three devices."
      : "DKG rehearsal failed closed.",
  };
}
