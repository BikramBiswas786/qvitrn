/** Shared rules for the three service desks. The file bytes never enter these functions. */

const REPLACE_BY_2035 = "Deprecated after 2030. Disallowed after 2035. NIST IR 8547.";

const RULES = [
  { test: /ml-?kem|kyber/i, kind: "keep", next: "ML-KEM-768", note: "Post-quantum key establishment. NIST’s default." },
  { test: /ml-?dsa|dilithium/i, kind: "keep", next: "ML-DSA-65", note: "Post-quantum signature." },
  { test: /slh-?dsa|sphincs/i, kind: "keep", next: "SLH-DSA", note: "Hash-based signature. Keep it." },
  { test: /aes-?256|chacha20/i, kind: "keep", next: "AES-256-GCM", note: "Symmetric. A quantum search does not remove it." },
  { test: /rsa|ecdsa|eddsa|ed25519|ecdh|x25519|diffie|secp256|prime256|p-256|p-384|p-521/i, kind: "replace", next: "ML-KEM-768 for keys, ML-DSA-65 for signatures", note: REPLACE_BY_2035 },
  { test: /\bdh\b|dsa\b/i, kind: "replace", next: "ML-KEM-768 for keys, ML-DSA-65 for signatures", note: REPLACE_BY_2035 },
  { test: /aes-?128/i, kind: "review", next: "AES-256-GCM", note: "Prefer 256-bit symmetric keys." },
  { test: /sha-?1\b|md5/i, kind: "replace", next: "SHA-384", note: "Broken or too short. Not a quantum issue. Replace it now." },
];

export function classifyLine(raw) {
  const text = String(raw || "").trim();
  if (!text) return null;
  const hit = RULES.find((rule) => rule.test.test(text));
  if (!hit) return { item: text.slice(0, 180), kind: "review", next: "Name the algorithm", note: "Not recognised. A person has to classify it." };
  return { item: text.slice(0, 180), kind: hit.kind, next: hit.next, note: hit.note };
}

export function classifyInventory(blob) {
  const lines = String(blob || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const source = lines.length ? lines : [];
  if (/BEGIN [A-Z ]+KEY|BEGIN CERTIFICATE/i.test(blob)) source.push(blob.replace(/\s+/g, " ").slice(0, 180));
  const rows = [];
  for (const line of source) {
    const row = classifyLine(line);
    if (row) rows.push(row);
  }
  return rows;
}

export function inventoryCanonical(rows) {
  const body = rows.map((row) => `${row.kind}\t${row.item}\t${row.next}`).join("\n");
  return `qv-pki-inventory@1\n${body}`;
}

export function existedCanonical({ fileName, sha384, claim, at }) {
  return ["qv-existed@1", `file: ${fileName}`, `sha384: ${sha384}`, `claim: ${claim}`, `at: ${at}`].join("\n");
}

export function releaseCanonical({ room, sha384, condition }) {
  return ["qv-room-release@1", `room: ${room}`, `sha384: ${sha384}`, `condition: ${condition}`].join("\n");
}
