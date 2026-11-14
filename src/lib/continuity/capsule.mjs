/**
 * qv-capsule@2
 * Two-level secret split: 2 of 3 groups, and 2 of 3 members inside a group.
 * Each member is a checksummed 4-letter line. The alphabet is our own.
 * Every word carries a 2-bit check over all 8 bits of its byte. Every line ends in a 4-byte SHA-384 check over
 * the group label, member label, and share bytes (including the x-coordinate). The signed share list binds the
 * same labels, and a salted secret check value refuses a combine that does not give back the dealt secret.
 * The split is shamir-secret-sharing, the package already in this app. That package publishes its own audits; this app has not been audited.
 * One ML-DSA-87 and one SLH-DSA-SHA2-256f cover the share hashes. Not vault@2. Not an audit.
 */
import { createSigner, foreignTrust, pinnedDual } from "../trust/trust.mjs";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, randomBytes } from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";
import { combine, split } from "shamir-secret-sharing";
import { canonical } from "./envelope.mjs";
import { collect, fromFrames, spray, toFrames } from "./fountain.mjs";

export const CAPSULE_TYPE = "qv-capsule@2";
const LINE = "qvcap2";
const LINE_CHECK = 4;
const C1 = "bcdfghjklmnprstv";
const VOW = "aeio";
const C2 = "wxyz";
const te = new TextEncoder();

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

/** @param {string} text */
function unb64(text) {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** @param {Uint8Array} left @param {Uint8Array} right */
function equal(left, right) {
  if (!left || !right || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}

/** @param {any} [byte] */
function wordCheck(byte) {
  return (byte ^ (byte >> 2) ^ (byte >> 4) ^ (byte >> 6)) & 3;
}

/** @param {any} [byte] */
export function encodeByte(byte) {
  const c1 = C1[byte >> 4];
  const v1 = VOW[(byte >> 2) & 3];
  const c2 = C2[byte & 3];
  const parity = VOW[wordCheck(byte)];
  return `${c1}${v1}${c2}${parity}`;
}

/** @param {any} [word] */
export function decodeByte(word) {
  if (typeof word !== "string" || word.length !== 4) return null;
  const i1 = C1.indexOf(word[0]);
  const i2 = VOW.indexOf(word[1]);
  const i3 = C2.indexOf(word[2]);
  const ip = VOW.indexOf(word[3]);
  if (i1 < 0 || i2 < 0 || i3 < 0 || ip < 0) return null;
  const byte = (i1 << 4) | (i2 << 2) | i3;
  if (ip !== wordCheck(byte)) return null;
  return byte;
}

/** @param {any} [group] @param {any} [member] @param {any} [bytes] */
function lineCheck(group, member, bytes) {
  const head = te.encode(`${LINE}|g${group}|m${member}|x${bytes[bytes.length - 1]}|`);
  return sha384(new Uint8Array([...head, ...bytes])).slice(0, LINE_CHECK);
}

/** @param {any} [salt] @param {any} [secret] */
function secretCheckOf(salt, secret) {
  return bytesToHex(sha384(new Uint8Array([...te.encode(`${CAPSULE_TYPE}|secret-check|`), ...salt, ...secret])));
}

/** @param {any} [group] @param {any} [member] @param {any} [bytes] */
function encodeShare(group, member, bytes) {
  const words = [...bytes, ...lineCheck(group, member, bytes)].map((byte) => encodeByte(byte));
  return words.join(" ");
}

/** @param {any} [line] */
function parseLine(line) {
  if (typeof line !== "string") return null;
  const parts = line.trim().split(/\s+/);
  const group = /^g([123])$/.exec(parts[1] || "");
  const member = /^m([123])$/.exec(parts[2] || "");
  if (parts[0] !== LINE || !group || !member || parts.length < 3 + 2 + LINE_CHECK) return null;
  const bytes = [];
  for (const word of parts.slice(3)) {
    const byte = decodeByte(word);
    if (byte == null) return null;
    bytes.push(byte);
  }
  const payload = new Uint8Array(bytes.slice(0, -LINE_CHECK));
  const check = bytes.slice(-LINE_CHECK);
  const g = Number(group[1]);
  const m = Number(member[1]);
  const want = lineCheck(g, m, payload);
  if (!check.every((byte, index) => byte === want[index])) {
    // Name a relabeled line: its words check out under another group/member label.
    for (let og = 1; og <= 3; og += 1) {
      for (let om = 1; om <= 3; om += 1) {
        const other = lineCheck(og, om, payload);
        if (check.every((byte, index) => byte === other[index])) return { relabeled: true };
      }
    }
    return null;
  }
  return { group: g, member: m, bytes: payload };
}

/** @param {any} [share] */
function shareHash(share) {
  return bytesToHex(sha384(te.encode(canonical({ t: "qv-capsule-share@2", group: share.group, member: share.member, bytes: b64(share.bytes) }))));
}

/** @param {any} [share] */
function lineOf(share) {
  return `${LINE} g${share.group} m${share.member} ${encodeShare(share.group, share.member, share.bytes)}`;
}

/** @param {any} [statement] */
function signedBytes(statement) {
  return te.encode(`qv-capsule@1|${bytesToHex(sha384(te.encode(canonical(statement))))}`);
}

/** @param {any} [pack] @param {any} [trust] */
function verifyCapsule(pack, trust) {
  if (pack?.statement?.type !== CAPSULE_TYPE) return fail("not a qv-capsule@2");
  if (pack.statement.groups?.t !== 2 || pack.statement.members?.t !== 2) return fail("threshold was downgraded");
  if (!pack.signatures?.mlDsa87 || !pack.signatures?.slhDsa) return fail("both category-5 signatures are required");
  const bytes = signedBytes(pack.statement);
  let dsaOk = false;
  let slhOk = false;
  try {
    dsaOk = ml_dsa87.verify(unb64(pack.signatures.mlDsa87.value), bytes, unb64(pack.signatures.mlDsa87.publicKey));
    slhOk = slh_dsa_sha2_256f.verify(unb64(pack.signatures.slhDsa.value), bytes, unb64(pack.signatures.slhDsa.publicKey));
  } catch {
    return fail("capsule signature refused");
  }
  if (!dsaOk || !slhOk) return fail("capsule signature refused");
  if (!pinnedDual(trust, CAPSULE_PURPOSE, pack.signatures)) return fail("capsule keys are not pinned in your trust root");
  return { ok: true, detail: "" };
}

export const CAPSULE_PURPOSE = "capsule-share-list";

export async function dealCapsule(secret = randomBytes(32), signer = createSigner(CAPSULE_PURPOSE)) {
  if (!(secret instanceof Uint8Array) || (secret.length !== 16 && secret.length !== 32)) return fail("capsule secret must be 16 or 32 bytes");
  const groups = await split(secret, 3, 2);
  const shares = [];
  for (let group = 0; group < groups.length; group += 1) {
    const members = await split(groups[group], 3, 2);
    for (let member = 0; member < members.length; member += 1) {
      shares.push({ group: group + 1, member: member + 1, bytes: members[member] });
    }
  }
  const shareHashes = shares.map((share) => shareHash(share)).sort();
  const checkSalt = randomBytes(16);
  const statement = {
    type: CAPSULE_TYPE,
    environment: "synthetic",
    groups: { t: 2, n: 3 },
    members: { t: 2, n: 3 },
    shareHashes,
    shareHashBinds: "group, member, share bytes (the last byte is the x-coordinate)",
    checkSalt: bytesToHex(checkSalt),
    secretCheck: secretCheckOf(checkSalt, secret),
    encoding: "qv-4letter-v2",
    liveTopic: false,
    maySpend: false,
    limits: [
      "two groups, and two members inside each group",
      "a flipped word fails the checksum",
      "a swapped group or member label does not open",
      "each word checks all 8 bits; each line ends in a 4-byte SHA-384 check over labels, x-coordinate, and bytes",
      "a combine that does not give back the dealt secret is refused by the signed secret check value",
      "own 4-letter alphabet and own frame codec",
      "a share line can be recovered from any full-rank set of drip frames",
      "this app has not had an independent review",
      "not an audit",
      "not vault@2",
    ],
  };
  const { dsa, slh } = signer;
  const bytes = signedBytes(statement);
  const pack = {
    type: CAPSULE_TYPE,
    statement,
    signatures: {
      mlDsa87: { algorithm: "ML-DSA-87", publicKey: b64(dsa.publicKey), value: b64(ml_dsa87.sign(bytes, dsa.secretKey)) },
      slhDsa: { algorithm: "SLH-DSA-SHA2-256f", publicKey: b64(slh.publicKey), value: b64(slh_dsa_sha2_256f.sign(bytes, slh.secretKey)) },
    },
  };
  const lines = shares.map(lineOf);
  const published = JSON.stringify(pack) + lines.join("\n");
  if (published.includes(b64(secret)) || published.includes("secretKey")) return fail("capsule published the secret");
  return { ok: true, pack, lines, shares: shares.length, trust: signer.trust };
}

/** @param {any} [line] */
export function checkShareLine(line) {
  const share = parseLine(line);
  if (share?.relabeled) return fail("label does not match this line");
  if (!share) return fail("share line refused");
  return { ok: true, group: share.group, member: share.member, detail: "Checksum held. The secret was not required." };
}

/** @param {any} [lines] */
export function inspectLines(lines) {
  if (!Array.isArray(lines)) return fail("share line refused");
  /** @type {any} */
  const found = [];
  for (const line of lines) {
    const share = parseLine(line);
    if (!share || share.relabeled) return fail("share line refused");
    found.push(share);
  }
  const missing = [];
  for (let group = 1; group <= 3; group += 1) {
    for (let member = 1; member <= 3; member += 1) {
      if (!found.some(/** @param {any} [share] */ (share) => share.group === group && share.member === member)) missing.push(`g${group}m${member}`);
    }
  }
  const groupsReady = [1, 2, 3].filter((group) => new Set(found.filter(/** @param {any} [share] */ (share) => share.group === group).map(/** @param {any} [share] */ (share) => share.member)).size >= 2);
  return {
    ok: true,
    missing,
    groupsReady,
    enough: groupsReady.length >= 2,
    detail: groupsReady.length >= 2 ? "Enough shares are present." : "The missing share is named before combine.",
  };
}

/** @param {any} [lines] @param {any} [pack] @param {any} [trust] */
export async function openCapsule(lines, pack, trust) {
  const verdict = verifyCapsule(pack, trust);
  if (!verdict.ok) return verdict;
  const allowed = new Set(pack.statement.shareHashes);
  const parsed = [];
  for (const line of lines || []) {
    const share = parseLine(line);
    if (share?.relabeled) return fail("share is not in this capsule");
    if (!share) return fail("share line refused");
    const hash = shareHash(share);
    if (!allowed.has(hash)) return fail("share is not in this capsule");
    parsed.push(share);
  }
  const byGroup = new Map();
  for (const share of parsed) {
    const list = byGroup.get(share.group) || [];
    list.push(share);
    byGroup.set(share.group, list);
  }
  const ready = [...byGroup.values()].filter((list) => new Set(list.map(/** @param {any} [item] */ (item) => item.member)).size >= 2);
  if (ready.length < 2) return fail(ready.length === 0 ? "threshold is 2" : "one group is not enough");
  try {
    const groupShares = [];
    for (const list of ready.slice(0, 2)) {
      groupShares.push(await combine(list.slice(0, 2).map(/** @param {any} [item] */ (item) => item.bytes)));
    }
    const secret = await combine(groupShares);
    const salt = hexToBytes(pack.statement.checkSalt);
    if (secretCheckOf(salt, secret) !== pack.statement.secretCheck) return fail("secret check value refused");
    return { ok: true, secret, detail: "Opened from two groups." };
  } catch {
    return fail("shares did not open");
  }
}

export async function rehearseCapsule() {
  const started = Date.now();
  let words = true;
  for (let byte = 0; byte < 256; byte += 1) {
    if (decodeByte(encodeByte(byte)) !== byte) words = false;
  }
  const secret = randomBytes(32);
  const dealt = await dealCapsule(secret);
  if (!dealt.ok) return { ok: false, steps: [{ id: "deal", ok: false, detail: dealt.detail }], ms: 0, status: "Capsule failed." };
  const opened = await openCapsule([dealt.lines[0], dealt.lines[1], dealt.lines[3], dealt.lines[4]], dealt.pack, dealt.trust);
  const oneGroup = await openCapsule(dealt.lines.slice(0, 3), dealt.pack, dealt.trust);
  const parts = dealt.lines[0].split(" ");
  const word = parts[3];
  const alphabet = "bcdfghjklmnprstv";
  parts[3] = alphabet[(alphabet.indexOf(word[0]) + 1) % alphabet.length] + word.slice(1);
  const flipped = await openCapsule([parts.join(" "), dealt.lines[1], dealt.lines[3], dealt.lines[4]], dealt.pack, dealt.trust);
  const swapped = dealt.lines[0].replace(" g1 m1 ", " g3 m3 ");
  const relabeled = await openCapsule([swapped, dealt.lines[3], dealt.lines[4], dealt.lines[6]], dealt.pack, dealt.trust);
  const checked = checkShareLine(dealt.lines[0]);
  const gap = inspectLines([dealt.lines[0], dealt.lines[1], dealt.lines[3]]);
  const sprayed = spray(te.encode(dealt.lines[0]));
  const fromParity = sprayed.ok ? collect(sprayed.droplets.slice(sprayed.k)) : { ok: false, bytes: new Uint8Array() };
  const lineBack = fromParity.ok ? new TextDecoder().decode(fromParity.bytes) : "";
  const framed = sprayed.ok ? toFrames(sprayed.droplets) : fail("drip frames refused");
  const frameDroplets = framed.ok ? fromFrames(framed.frames.slice(2)) : fail("drip frames refused");
  const fromFramesOnly = frameDroplets.ok ? collect(frameDroplets.droplets) : { ok: false, bytes: new Uint8Array() };
  const frameLine = fromFramesOnly.ok ? new TextDecoder().decode(fromFramesOnly.bytes) : "";
  const foreignOpen = await openCapsule([dealt.lines[0], dealt.lines[1], dealt.lines[3], dealt.lines[4]], dealt.pack, foreignTrust());
  const steps = [
    { id: "word-roundtrip", ok: words === true, detail: "256 words round-trip." },
    { id: "checksum-without-secret", ok: checked.ok === true && checked.group === 1 && checked.member === 1, detail: "Checksum held. The secret was not required." },
    { id: "names-the-gap", ok: gap.ok === true && gap.enough === false && gap.missing.includes("g2m2"), detail: "The missing share is named before combine." },
    { id: "two-levels-open", ok: opened.ok === true && equal(opened.secret, secret), detail: "Two levels opened." },
    { id: "one-group-refused", ok: oneGroup.detail === "one group is not enough", detail: "One group refused." },
    { id: "flipped-word-refused", ok: flipped.ok === false, detail: "A flipped word refused." },
    { id: "swapped-label-refused", ok: relabeled.ok === false && relabeled.detail === "share is not in this capsule", detail: "A swapped label refused." },
    { id: "drip-frames-any-order", ok: lineBack === dealt.lines[0], detail: "The share line came back from the parity frames, in any order." },
    { id: "frames", ok: framed.ok === true && frameLine === dealt.lines[0] && framed.frames.length > 2, detail: "Line recovered even with the first two frames dropped." },
    { id: "unpinned-keys-refused", ok: foreignOpen.ok === false, detail: "Keys not pinned in your trust root were refused." },
    { id: "secret-absent", ok: !dealt.lines.join("\n").includes(b64(secret)), detail: "The lines do not contain the secret." },
  ];
  const ok = steps.every((step) => step.ok);
  const ms = Date.now() - started;
  return {
    ok,
    steps,
    ms,
    sample: dealt.lines[0],
    status: ok ? `Two levels opened. One group refused. A flipped word refused. ${dealt.shares} lines in ${ms} ms.` : "Capsule failed.",
  };
}
