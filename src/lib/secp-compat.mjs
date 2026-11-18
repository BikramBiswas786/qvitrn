// @ts-nocheck
/**
 * secp256k1 field and point used by Feldman and FROST.
 * Package lock is @noble/curves 1.9.1 (ProjectivePoint). A newer install exposes Point.Fn.
 * Both shapes are accepted so the recovery page and Action Guard load on either one.
 */
import { secp256k1 } from "@noble/curves/secp256k1.js";

// Typed loosely on purpose: the installed version decides which of the two shapes exists.
const curve = /** @type {any} */ (secp256k1);
const NATIVE = curve.Point?.Fn ? curve.Point : null;
const LEGACY = !NATIVE && secp256k1.ProjectivePoint && secp256k1.CURVE?.n ? secp256k1.ProjectivePoint : null;

if (!NATIVE && !LEGACY) {
  throw new Error("secp256k1 is missing both Point.Fn and ProjectivePoint");
}

/** @param {any} [value] @param {any} [order] */
function mod(value, order) {
  const rest = value % order;
  return rest >= 0n ? rest : rest + order;
}

/** @param {any} [bytes] */
function bytesToNumber(bytes) {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) + BigInt(byte);
  return value;
}

/** @param {any} [value] @param {any} [length] */
function numberToBytes(value, length) {
  const out = new Uint8Array(length);
  let left = value;
  for (let index = length - 1; index >= 0; index -= 1) {
    out[index] = Number(left & 0xffn);
    left >>= 8n;
  }
  return out;
}

/** @param {any} [order] */
function legacyField(order) {
  const inv = /** @param {any} [value] */ (value) => {
    if (value === 0n) throw new Error("no inverse");
    let base = mod(value, order);
    let exp = order - 2n;
    let result = 1n;
    while (exp > 0n) {
      if (exp & 1n) result = mod(result * base, order);
      base = mod(base * base, order);
      exp >>= 1n;
    }
    return result;
  };
  return {
    ORDER: order,
    BYTES: 32,
    ZERO: 0n,
    ONE: 1n,
    isLE: false,
    fromBytes(/** @type {any} */ bytes) {
      if (!(bytes instanceof Uint8Array) || bytes.length !== 32) throw new Error("scalar must be 32 bytes");
      const value = bytesToNumber(bytes);
      if (value >= order) throw new Error("scalar out of range");
      return value;
    },
    toBytes(/** @type {any} */ value) {
      return numberToBytes(mod(value, order), 32);
    },
    is0(/** @type {any} */ value) {
      return value === 0n;
    },
    isValid(/** @type {any} */ value) {
      return typeof value === "bigint" && value >= 0n && value < order;
    },
    eql(/** @type {any} */ left, /** @type {any} */ right) {
      return left === right;
    },
    create(/** @type {any} */ value) {
      return mod(value, order);
    },
    add(/** @type {any} */ left, /** @type {any} */ right) {
      return mod(left + right, order);
    },
    sub(/** @type {any} */ left, /** @type {any} */ right) {
      return mod(left - right, order);
    },
    mul(/** @type {any} */ left, /** @type {any} */ right) {
      return mod(left * right, order);
    },
    neg(/** @type {any} */ value) {
      return mod(-value, order);
    },
    inv,
    div(/** @type {any} */ left, /** @type {any} */ right) {
      return mod(left * inv(right), order);
    },
  };
}

/** @param {any} [point] */
function wrapLegacy(point) {
  return {
    _p: point,
    add(/** @type {any} */ other) {
      return wrapLegacy(point.add(other._p));
    },
    subtract(/** @type {any} */ other) {
      return wrapLegacy(point.subtract(other._p));
    },
    negate() {
      return wrapLegacy(point.negate());
    },
    multiply(/** @type {any} */ scalar) {
      return wrapLegacy(point.multiply(scalar));
    },
    equals(/** @type {any} */ other) {
      return point.equals(other._p);
    },
    toBytes() {
      return point.toRawBytes(true);
    },
  };
}

const legacyPoint = LEGACY
  ? {
      BASE: wrapLegacy(LEGACY.BASE),
      ZERO: wrapLegacy(LEGACY.ZERO),
      fromBytes(/** @type {any} */ bytes) {
        return wrapLegacy(LEGACY.fromHex(bytes));
      },
    }
  : null;

export const Point = NATIVE ?? legacyPoint;
export const Fn = NATIVE ? NATIVE.Fn : legacyField(secp256k1.CURVE.n);
export const CURVES_MAJOR = NATIVE ? 2 : 1;
