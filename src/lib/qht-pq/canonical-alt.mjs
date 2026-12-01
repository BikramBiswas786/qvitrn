/** Independent copy of the canonical encoder. Do not import ./canonical.mjs. */

function encodeString(value) {
  return JSON.stringify(value);
}

export function canonicalJsonAlt(value) {
  if (value === null) return "null";
  if (value === true) return "true";
  if (value === false) return "false";
  if (typeof value === "number") {
    if (!Number.isInteger(value) || !Number.isSafeInteger(value)) throw new Error("integer");
    return "" + value;
  }
  if (typeof value === "string") return encodeString(value);
  if (Array.isArray(value)) {
    let out = "[";
    for (let i = 0; i < value.length; i += 1) {
      if (i) out += ",";
      out += canonicalJsonAlt(value[i]);
    }
    return out + "]";
  }
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    let out = "{";
    for (let i = 0; i < keys.length; i += 1) {
      if (i) out += ",";
      out += encodeString(keys[i]) + ":" + canonicalJsonAlt(value[keys[i]]);
    }
    return out + "}";
  }
  throw new Error("type");
}
