// @ts-nocheck
/**
 * RFC 8785 subset used by qvitrn-receipt@1.
 * UTF-8 only. No silent Unicode normalization. Integers only.
 * No NaN, Infinity, or -0. Arrays keep order. Object keys sort by UTF-16 code units.
 * Duplicate keys are rejected before JSON.parse, which would otherwise keep the last one.
 */

const WS = new Set([" ", "\n", "\r", "\t"]);

export class ReceiptError extends Error {
  /** @param {string} code @param {string} detail */
  constructor(code, detail) {
    super(detail);
    this.name = "ReceiptError";
    this.code = code;
  }
}

/** @param {string} text */
export function rejectDuplicateKeys(text) {
  if (typeof text !== "string") throw new ReceiptError("json", "Receipt text must be a string.");
  if (text.charCodeAt(0) === 0xfeff) throw new ReceiptError("json", "A byte-order mark is not allowed.");
  let i = 0;
  const n = text.length;

  function skipWs() {
    while (i < n && WS.has(text[i])) i += 1;
  }

  function parseString() {
    if (text[i] !== '"') throw new ReceiptError("json", "A string was required.");
    i += 1;
    let out = "";
    while (i < n) {
      const c = text[i];
      i += 1;
      if (c === '"') return out;
      if (c === "\\") {
        const e = text[i];
        i += 1;
        if (e === "u") {
          const hex = text.slice(i, i + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new ReceiptError("utf8", "A \\u escape is not four hex digits.");
          i += 4;
          const code = Number.parseInt(hex, 16);
          out += String.fromCharCode(code);
        } else if (e === '"' || e === "\\" || e === "/" || e === "b" || e === "f" || e === "n" || e === "r" || e === "t") {
          out += { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", '"': '"', "\\": "\\", "/": "/" }[e];
        } else throw new ReceiptError("json", "Unknown string escape.");
      } else {
        if (c.charCodeAt(0) < 0x20) throw new ReceiptError("utf8", "A raw control character is not allowed in a string.");
        out += c;
      }
    }
    throw new ReceiptError("json", "A string was not closed.");
  }

  function parseNumber() {
    const start = i;
    if (text[i] === "-") i += 1;
    if (text[i] === "0") {
      i += 1;
    } else if (text[i] >= "1" && text[i] <= "9") {
      while (i < n && text[i] >= "0" && text[i] <= "9") i += 1;
    } else throw new ReceiptError("number", "A number is not a canonical integer.");
    const rest = text[i];
    if (rest === "." || rest === "e" || rest === "E") {
      throw new ReceiptError("number", "Only integers are allowed. Fractions and exponents are rejected.");
    }
    const token = text.slice(start, i);
    if (token === "-0" || token === "-") throw new ReceiptError("number", "Negative zero and a bare minus are rejected.");
    if (token.length > 1 && token[0] === "0") throw new ReceiptError("number", "A leading zero is rejected.");
  }

  function parseLiteral(word) {
    if (text.slice(i, i + word.length) !== word) throw new ReceiptError("json", "Malformed literal.");
    i += word.length;
  }

  function parseValue() {
    skipWs();
    const c = text[i];
    if (c === "{") return parseObject();
    if (c === "[") return parseArray();
    if (c === '"') {
      parseString();
      return;
    }
    if (c === "t") return parseLiteral("true");
    if (c === "f") return parseLiteral("false");
    if (c === "n") return parseLiteral("null");
    if (c === "-" || (c >= "0" && c <= "9")) return parseNumber();
    throw new ReceiptError("json", "Malformed JSON.");
  }

  function parseObject() {
    i += 1;
    skipWs();
    const seen = new Set();
    if (text[i] === "}") {
      i += 1;
      return;
    }
    for (;;) {
      skipWs();
      const key = parseString();
      if (seen.has(key)) throw new ReceiptError("duplicate-key", `Duplicate key "${key}".`);
      seen.add(key);
      skipWs();
      if (text[i] !== ":") throw new ReceiptError("json", "A colon was required.");
      i += 1;
      parseValue();
      skipWs();
      if (text[i] === ",") {
        i += 1;
        continue;
      }
      if (text[i] === "}") {
        i += 1;
        return;
      }
      throw new ReceiptError("json", "An object was not closed.");
    }
  }

  function parseArray() {
    i += 1;
    skipWs();
    if (text[i] === "]") {
      i += 1;
      return;
    }
    for (;;) {
      parseValue();
      skipWs();
      if (text[i] === ",") {
        i += 1;
        continue;
      }
      if (text[i] === "]") {
        i += 1;
        return;
      }
      throw new ReceiptError("json", "An array was not closed.");
    }
  }

  parseValue();
  skipWs();
  if (i !== n) throw new ReceiptError("json", "Trailing data after the JSON value.");
}

/** @param {string} value */
export function assertUnicode(value) {
  for (let i = 0; i < value.length; i += 1) {
    const c = value.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) throw new ReceiptError("utf8", "A lone high surrogate is rejected.");
      i += 1;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      throw new ReceiptError("utf8", "A lone low surrogate is rejected.");
    }
  }
}

/** @param {unknown} value @returns {unknown} */
export function normalize(value) {
  if (value === null) return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || !Number.isInteger(value) || Object.is(value, -0)) {
      throw new ReceiptError("number", "Only finite integers are allowed. NaN, Infinity, fractions, and -0 are rejected.");
    }
    return value;
  }
  if (typeof value === "string") {
    assertUnicode(value);
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => normalize(item));
  if (typeof value === "object") {
    const keys = Object.keys(value).sort();
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const key of keys) out[key] = normalize(/** @type {Record<string, unknown>} */ (value)[key]);
    return out;
  }
  throw new ReceiptError("type", "A value has a type this profile does not sign.");
}

/** @param {unknown} value */
export function canonicalize(value) {
  return JSON.stringify(normalize(value));
}

/** @param {string} text */
export function strictParse(text) {
  rejectDuplicateKeys(text);
  try {
    return JSON.parse(text);
  } catch {
    throw new ReceiptError("json", "Malformed JSON.");
  }
}
