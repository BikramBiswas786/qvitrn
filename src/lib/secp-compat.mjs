/**
 * secp256k1 field and point used by Feldman and FROST.
 * Package lock is @noble/curves 1.9.1 (ProjectivePoint). A newer install exposes Point.Fn.
 * Both shapes are accepted so the recovery page and Action Guard load on either one.
 */
import { secp256k1 } from "@noble/curves/secp256k1.js";

const NATIVE = secp256k1.Point?.Fn ? secp256k1.Point : null;
const LEGACY = !NATIVE && secp256k1.ProjectivePoint && secp256k1.CURVE?.n ? secp256k1.ProjectivePoint : null;

if (!NATIVE && !LEGACY) {
  throw new Error("secp256k1 is missing both Point.Fn and ProjectivePoint");
}

function mod(value, order) {
  const rest = value % order;
  return rest >= 0n ? rest : rest + order;
}

function bytesToNumber(bytes) {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) + BigInt(byte);
  return value;
}

function numberToBytes(value, length) {
  const out = new Uint8Array(length);
  let left = value;
  for (let index = length - 1; index >= 0; index -= 1) {
    out[index] = Number(left & 0xffn);
    left >>= 8n;
  }
  return out;
}

function legacyField(order) {
  const inv = (value) => {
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
    fromBytes(bytes) {
      if (!(bytes instanceof Uint8Array) || bytes.length !== 32) throw new Error("scalar must be 32 bytes");
      const value = bytesToNumber(bytes);
      if (value >= order) throw new Error("scalar out of range");
      return value;
    },
    toBytes(value) {
      return numberToBytes(mod(value, order), 32);
    },
    is0(value) {
      return value === 0n;
    },
    isValid(value) {
      return typeof value === "bigint" && value >= 0n && value < order;
    },
    eql(left, right) {
      return left === right;
    },
    create(value) {
      return mod(value, order);
    },
    add(left, right) {
      return mod(left + right, order);
    },
    sub(left, right) {
      return mod(left - right, order);
    },
    mul(left, right) {
      return mod(left * right, order);
    },
    neg(value) {
      return mod(-value, order);
    },
    inv,
    div(left, right) {
      return mod(left * inv(right), order);
    },
  };
}

function wrapLegacy(point) {
  return {
    _p: point,
    add(other) {
      return wrapLegacy(point.add(other._p));
    },
    subtract(other) {
      return wrapLegacy(point.subtract(other._p));
    },
    negate() {
      return wrapLegacy(point.negate());
    },
    multiply(scalar) {
      return wrapLegacy(point.multiply(scalar));
    },
    equals(other) {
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
      fromBytes(bytes) {
        return wrapLegacy(LEGACY.fromHex(bytes));
      },
    }
  : null;

export const Point = NATIVE ?? legacyPoint;
export const Fn = NATIVE ? NATIVE.Fn : legacyField(secp256k1.CURVE.n);
export const CURVES_MAJOR = NATIVE ? 2 : 1;
