/** RFC 8785 for the types this protocol allows. Floats and undefined are rejected. */

function encodeString(value) {
  return JSON.stringify(value);
}

export function canonicalJson(value) {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isInteger(value) || !Number.isSafeInteger(value)) {
      throw new Error("QHT-PQ-1 allows only safe integers.");
    }
    return String(value);
  }
  if (typeof value === "string") return encodeString(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  if (typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${encodeString(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  throw new Error("QHT-PQ-1 cannot encode this value.");
}
