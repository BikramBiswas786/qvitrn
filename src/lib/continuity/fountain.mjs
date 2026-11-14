/**
 * qv-fountain@1
 * Random linear droplets over GF(256). Any full-rank set recovers the bytes.
 * Drip frames: the alphabet and the coefficients are our own.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";

const BLOCK = 32;

/**
 * A refusal. Typed loosely so callers can read fields of the success shape after checking ok.
 * @param {string} detail
 * @returns {any}
 */
function fail(detail) {
  return { ok: false, detail };
}

/** @param {any} [a] @param {any} [b] */
function mul(a, b) {
  let p = 0;
  let x = a;
  let y = b;
  for (let i = 0; i < 8; i += 1) {
    if (y & 1) p ^= x;
    x <<= 1;
    if (x & 0x100) x ^= 0x11b;
    y >>= 1;
  }
  return p & 255;
}

/** @param {any} [a] */
function inv(a) {
  let r = 1;
  let x = a;
  let e = 254;
  while (e) {
    if (e & 1) r = mul(r, x);
    x = mul(x, x);
    e >>= 1;
  }
  return r;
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

const DIGEST = 8;
const te = new TextEncoder();

/** @param {any} [bytes] */
function payloadDigest(bytes) {
  return sha384(new Uint8Array([...te.encode("qv-fountain@1|payload|"), ...bytes])).slice(0, DIGEST);
}

/** @param {any} [k] @param {any} [coeff] @param {any} [data] */
function dropletCheck(k, coeff, data) {
  const head = te.encode(`qv-fountain@1|droplet|${k}|`);
  return bytesToHex(sha384(new Uint8Array([...head, ...coeff, ...data])).slice(0, DIGEST));
}

/** @param {any} [bytes] */
function frame(bytes) {
  const body = new Uint8Array(2 + DIGEST + bytes.length);
  body[0] = bytes.length >> 8;
  body[1] = bytes.length & 255;
  body.set(payloadDigest(bytes), 2);
  body.set(bytes, 2 + DIGEST);
  const k = Math.ceil(body.length / BLOCK);
  const out = new Uint8Array(k * BLOCK);
  out.set(body);
  return out;
}

/** @param {any} [bytes] */
function unframe(bytes) {
  if (bytes.length < 2 + DIGEST) return null;
  const length = (bytes[0] << 8) | bytes[1];
  if (length < 1 || length > bytes.length - 2 - DIGEST) return null;
  const out = bytes.slice(2 + DIGEST, 2 + DIGEST + length);
  const want = payloadDigest(out);
  let diff = 0;
  for (let i = 0; i < DIGEST; i += 1) diff |= want[i] ^ bytes[2 + i];
  return diff === 0 ? out : null;
}

/** @param {any} [k] @param {any} [coeff] @param {any} [data] */
function droplet(k, coeff, data) {
  const check = dropletCheck(k, coeff, data);
  return { type: "qv-fountain@1", k, coeff: b64(coeff), data: b64(data), check };
}

/** @param {any} [bytes] @param {any} [extra] */
export function spray(bytes, extra) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 1 || bytes.length > 2048) return fail("drip frames refused");
  const payload = frame(bytes);
  const k = payload.length / BLOCK;
  const extras = Number.isInteger(extra) ? extra : k + 4;
  if (k > 64 || extras < k || extras > 128) return fail("drip frames refused");
  const droplets = [];
  for (let i = 0; i < k; i += 1) {
    const coeff = new Uint8Array(k);
    coeff[i] = 1;
    droplets.push(droplet(k, coeff, payload.subarray(i * BLOCK, (i + 1) * BLOCK)));
  }
  for (let n = 0; n < extras; n += 1) {
    const coeff = randomBytes(k);
    if (coeff.every((item) => item === 0)) coeff[0] = 1;
    const data = new Uint8Array(BLOCK);
    for (let i = 0; i < k; i += 1) {
      if (coeff[i] === 0) continue;
      const src = payload.subarray(i * BLOCK, (i + 1) * BLOCK);
      for (let j = 0; j < BLOCK; j += 1) data[j] ^= mul(coeff[i], src[j]);
    }
    droplets.push(droplet(k, coeff, data));
  }
  return { ok: true, droplets, k, detail: `${droplets.length} droplets. Any full-rank set of ${k} recovers the bytes.` };
}

/** @param {any} [droplets] */
export function toFrames(droplets) {
  if (!Array.isArray(droplets) || droplets.length < 1) return fail("drip frames refused");
  const frames = droplets.map((drop, index) => {
    if (drop?.type !== "qv-fountain@1") return null;
    return { type: "qv-frame@1", n: index + 1, of: droplets.length, k: drop.k, coeff: drop.coeff, data: drop.data, check: drop.check };
  });
  if (frames.some((frame) => !frame)) return fail("drip frames refused");
  return { ok: true, frames, detail: `${frames.length} frames. Any full-rank subset recovers.` };
}

/** @param {any} [frames] */
export function fromFrames(frames) {
  if (!Array.isArray(frames) || frames.length < 1) return fail("drip frames refused");
  const droplets = [];
  for (const frame of frames) {
    if (frame?.type !== "qv-frame@1" || !Number.isInteger(frame.k)) return fail("drip frames refused");
    droplets.push({ type: "qv-fountain@1", k: frame.k, coeff: frame.coeff, data: frame.data, check: frame.check });
  }
  return { ok: true, droplets };
}

/** @param {any} [droplets] */
function rowsOf(droplets) {
  if (!Array.isArray(droplets) || droplets.length < 1) return null;
  const k = droplets[0]?.k;
  if (!Number.isInteger(k) || k < 1 || k > 64) return null;
  const rows = [];
  for (const item of droplets) {
    if (item?.type !== "qv-fountain@1" || item.k !== k) return null;
    let coeff;
    let data;
    try {
      coeff = unb64(item.coeff);
      data = unb64(item.data);
    } catch {
      return null;
    }
    if (coeff.length !== k || data.length !== BLOCK) return null;
    if (typeof item.check !== "string" || dropletCheck(k, coeff, data) !== item.check) return null;
    rows.push({ c: coeff, d: data });
  }
  return { k, rows };
}

/** @param {any} [rows] @param {any} [k] */
function solve(rows, k) {
  const work = rows.map(/** @param {any} [row] */ (row) => ({ c: row.c.slice(), d: row.d.slice() }));
  let rank = 0;
  const pivotAt = Array(k).fill(-1);
  for (let col = 0; col < k; col += 1) {
    let pivot = -1;
    for (let row = rank; row < work.length; row += 1) {
      if (work[row].c[col] !== 0) {
        pivot = row;
        break;
      }
    }
    if (pivot < 0) continue;
    const swap = work[rank];
    work[rank] = work[pivot];
    work[pivot] = swap;
    const scale = inv(work[rank].c[col]);
    for (let j = col; j < k; j += 1) work[rank].c[j] = mul(work[rank].c[j], scale);
    for (let j = 0; j < BLOCK; j += 1) work[rank].d[j] = mul(work[rank].d[j], scale);
    for (let row = 0; row < work.length; row += 1) {
      if (row === rank || work[row].c[col] === 0) continue;
      const factor = work[row].c[col];
      for (let j = col; j < k; j += 1) work[row].c[j] ^= mul(factor, work[rank].c[j]);
      for (let j = 0; j < BLOCK; j += 1) work[row].d[j] ^= mul(factor, work[rank].d[j]);
    }
    pivotAt[col] = rank;
    rank += 1;
  }
  if (rank < k) return null;
  const out = new Uint8Array(k * BLOCK);
  for (let col = 0; col < k; col += 1) out.set(work[pivotAt[col]].d, col * BLOCK);
  return out;
}

/** @param {any} [droplets] */
export function collect(droplets) {
  const parsed = rowsOf(droplets);
  if (!parsed) return fail("drip frames refused");
  const solved = solve(parsed.rows, parsed.k);
  if (!solved) return fail("not enough rank");
  const bytes = unframe(solved);
  if (!bytes) return fail("drip frames refused");
  return { ok: true, bytes, detail: "Recovered from the droplets that were present." };
}

export function stressFountain(trials = 24) {
  const started = Date.now();
  let recovered = 0;
  for (let trial = 0; trial < trials; trial += 1) {
    const secret = randomBytes(40 + (trial % 50));
    const sprayed = spray(secret);
    if (!sprayed.ok) return { ok: false, detail: sprayed.detail, ms: Date.now() - started };
    const parity = sprayed.droplets.slice(sprayed.k);
    const kept = parity.filter(/** @param {any} [_] @param {any} [index] */ (_, index) => ((index * 17 + trial) % 5) !== 0);
    const opened = collect(kept.length >= sprayed.k ? kept : parity);
    if (!opened.ok || opened.bytes.length !== secret.length) return { ok: false, detail: opened.detail || "length", ms: Date.now() - started };
    let diff = 0;
    for (let i = 0; i < secret.length; i += 1) diff |= secret[i] ^ opened.bytes[i];
    if (diff !== 0) return { ok: false, detail: "drip frames mismatch", ms: Date.now() - started };
    const damaged = parity.map(/** @param {any} [item] */ (item) => ({ ...item }));
    damaged[0] = { ...damaged[0], data: damaged[0].data.slice(0, -1) + "A" };
    if (collect([damaged[0], ...parity.slice(1)]).ok) return { ok: false, detail: "damaged droplet was accepted", ms: Date.now() - started };
    if (collect(parity.slice(0, sprayed.k - 1)).ok) return { ok: false, detail: "a short set was accepted", ms: Date.now() - started };
    recovered += 1;
  }
  return { ok: true, recovered, ms: Date.now() - started, detail: `${recovered} random losses recovered. A damaged frame was refused.` };
}
