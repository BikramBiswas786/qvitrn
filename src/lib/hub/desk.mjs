/** Shared rules for the three service desks. The file bytes never enter these functions. */

export const IR8547_URL = "https://doi.org/10.6028/NIST.IR.8547";
const IR8547_NOTE = "Deprecated after 2030, disallowed after 2035 (NIST IR 8547, Oct 2026).";
const BELOW_MINIMUM_NOTE = "Already below the 112-bit minimum. Replace it now.";
const KEEP_SYMMETRIC_NOTE = "Symmetric. Keep the 256-bit size.";
const BROKEN_NOTE = "Already broken or disallowed. Not a quantum issue. Replace it now.";
const CLASSICAL_NEXT = "ML-KEM-768 for keys, ML-DSA-65 for signatures";
const CLASSICAL_NEXT_CNSA = "ML-KEM-1024 for keys, ML-DSA-87 for signatures";
const FN_DSA_LABEL = "post-quantum, not yet standardized (FIPS 206 draft)";
const CLASSICAL_LABEL = "replace (deprecated after 2030; disallowed after 2035)";
const CNSA_SHA_LABEL = "review (CNSA requires SHA-384/512; LMS SHA-256/192 exception)";

/** Most lines one list may hold. Larger lists are refused, never cut short. */
export const MAX_INVENTORY_LINES = 2000;
/** A single line longer than this is not read token by token. */
const MAX_LINE_CHARS = 20000;

/**
 * @typedef {"keep" | "review" | "replace"} Kind
 * @typedef {{ kind: Kind, label: string, next: string, note: string, ref?: string }} Verdict
 * @typedef {{ name: string, kind: Kind, label: string }} Found
 * @typedef {{ item: string, kind: Kind, label: string, next: string, note: string, found: Found[], ref?: string, mode?: string }} Row
 * @typedef {{ cnsa?: boolean }} ClassifyOptions
 * @typedef {{ re: RegExp, make: (m: string[], cnsa: boolean) => { name: string, verdict: Verdict } }} Detector
 */

const SEVERITY = { keep: 1, review: 2, replace: 3 };

/**
 * @param {Kind} kind
 * @param {string} next
 * @param {string} note
 * @param {string} [label]
 * @param {string} [ref]
 * @returns {Verdict}
 */
function verdict(kind, next, note, label = kind, ref) {
  return ref ? { kind, label, next, note, ref } : { kind, label, next, note };
}

/** @param {boolean} cnsa */
function classical(cnsa) {
  return verdict("replace", cnsa ? CLASSICAL_NEXT_CNSA : CLASSICAL_NEXT, IR8547_NOTE, cnsa ? "replace" : CLASSICAL_LABEL, IR8547_URL);
}

/** @param {boolean} cnsa @param {string | undefined} size */
function belowMinimumOr(cnsa, size) {
  if (size && Number(size) < 2048) return verdict("replace", cnsa ? CLASSICAL_NEXT_CNSA : CLASSICAL_NEXT, BELOW_MINIMUM_NOTE, cnsa ? "replace" : "replace (below the 112-bit minimum)");
  return classical(cnsa);
}

const B = "(?<![a-z0-9])";
const E = "(?![a-z0-9])";
const CURVE = "curve ?25519|secp ?(?:256|384) ?r ?1|nist ?p ?(?:256|384)|p ?(?:256|384)";
const CLASSICAL_KEX = `x ?25519|x ?448|(?:ec ?dhe? ?)?(?:${CURVE})|ec ?dhe?`;
const KEM_NAME = "ml ?kem(?: ?(?:512|768|1024))?|kyber(?: ?(?:512|768|1024))?(?: ?draft ?\\d+)?";
const HYBRID_GLUE = "(?: ?(?:plus|and|with|hybrid|combined))*";
const HASH_NOTE = "Hash. Keep it.";
const SHA_NEXT = "SHA-384 or SHA-512";

/**
 * Detectors run in order on a normalised copy of the line (lower case, every run of
 * punctuation becomes one space). A match is cut out before the next detector runs, so
 * "ml dsa" is never also read as "dsa" and "x25519mlkem768" is never also read as "x25519".
 * @type {Detector[]}
 */
const DETECTORS = [
  {
    re: new RegExp(`${B}(?:(?:${CLASSICAL_KEX})${HYBRID_GLUE} ?(?:${KEM_NAME})|(?:${KEM_NAME})${HYBRID_GLUE} ?(?:${CLASSICAL_KEX}))${E}`, "g"),
    make: (m, cnsa) => {
      const size = /(?:kem|kyber) ?(512|768|1024)/.exec(m[0])?.[1];
      const small = size && size !== "1024" ? `ML-KEM-${size} below CNSA; ` : "";
      return {
        name: "hybrid key exchange",
        verdict: cnsa
          ? verdict("review", "ML-KEM-1024", "Not broken. CNSA 2.0 asks for ML-KEM-1024 on its own, not a hybrid.", `review (${small}non-standard hybrids not for NSS mission systems)`)
          : verdict("keep", "Keep the hybrid", "Hybrid of a classical and a post-quantum key exchange. Keep it.", "keep (hybrid)"),
      };
    },
  },
  {
    re: new RegExp(`${B}xmss ?mt${E}`, "g"),
    make: (_m, cnsa) => ({
      name: "XMSS^MT",
      verdict: cnsa
        ? verdict("replace", "XMSS or LMS", "Multi-tree hash-based signatures are not allowed in CNSA 2.0.", "replace (multi-tree not allowed)")
        : verdict("keep", "XMSS^MT", "Hash-based signature. Keep it."),
    }),
  },
  {
    re: new RegExp(`${B}hss${E}`, "g"),
    make: (_m, cnsa) => ({
      name: "HSS",
      verdict: cnsa
        ? verdict("replace", "XMSS or LMS", "Multi-tree hash-based signatures are not allowed in CNSA 2.0.", "replace (multi-tree not allowed)")
        : verdict("keep", "HSS", "Hash-based signature. Keep it."),
    }),
  },
  {
    re: new RegExp(`${B}(lms|xmss)(?: ?(?:sha ?(?:2 ?)?|shake ?)?(?:256|192)(?: ?(192|256))?)?${E}`, "g"),
    make: (m, cnsa) => {
      const name = m[1].toUpperCase();
      // LMS SHA-256/192 is the parameter set CNSA 2.0 recommends.
      const recommended = name === "LMS" && /sha ?2? ?256 ?192/.test(m[0]);
      const label = recommended ? "keep (firmware/software signing only; recommended set)" : "keep (firmware/software signing only)";
      return {
        name,
        verdict: cnsa
          ? verdict("keep", name, "Hash-based signature. CNSA 2.0 allows it for firmware and software signing only.", label)
          : verdict("keep", name, "Hash-based signature. Keep it."),
      };
    },
  },
  {
    re: new RegExp(`${B}(?:slh ?dsa|sphincs)(?: ?(?:sha ?2|shake)(?: ?(?:128|192|256) ?[sf]?)?)?${E}`, "g"),
    make: (_m, cnsa) => ({
      name: "SLH-DSA",
      verdict: cnsa
        ? verdict("replace", "ML-DSA-87", "SLH-DSA is not approved for national security systems under CNSA 2.0.", "replace (not approved for any use in NSS)")
        : verdict("keep", "SLH-DSA", "Hash-based signature. Keep it."),
    }),
  },
  {
    re: new RegExp(`${B}(?:fn ?dsa|falcon)(?: ?(?:512|1024|padded))?${E}`, "g"),
    make: (_m, cnsa) => ({
      name: "FN-DSA (Falcon)",
      verdict: cnsa
        ? verdict("replace", "ML-DSA-87", "Post-quantum signature, draft standard. NSA does not plan to add it to CNSA 2.0.", "replace (NSA does not plan to add FN-DSA)")
        : verdict("review", "FN-DSA once FIPS 206 is final", "Post-quantum signature, draft standard. Do not replace it. Check again when FIPS 206 is final.", FN_DSA_LABEL),
    }),
  },
  {
    re: new RegExp(`${B}hash ?ml ?dsa(?: ?(44|65|87))?${E}`, "g"),
    make: (m, cnsa) => {
      const name = m[1] ? `HashML-DSA-${m[1]}` : "HashML-DSA";
      return {
        name,
        verdict: cnsa
          ? verdict("review", "ML-DSA-87", "Not broken. CNSA 2.0 does not allow the pre-hash variant at present.", "review (not allowed in CNSA 2.0 at present)")
          : verdict("keep", name, "Post-quantum signature (pre-hash variant)."),
      };
    },
  },
  {
    re: new RegExp(`${B}(?:ml ?dsa(?: ?(44|65|87))?|dilithium(?: ?(2|3|5))?)${E}`, "g"),
    make: (m, cnsa) => {
      const legacy = /** @type {Record<string, string>} */ ({ 2: "44", 3: "65", 5: "87" });
      const size = m[1] ?? legacy[m[2]] ?? "";
      const name = size ? `ML-DSA-${size}` : "ML-DSA";
      if (!cnsa) return { name, verdict: verdict("keep", size ? name : "ML-DSA-65", "Post-quantum signature.") };
      if (size === "87") return { name, verdict: verdict("keep", name, "Post-quantum signature.") };
      return { name, verdict: verdict("review", "ML-DSA-87", "Not broken. CNSA 2.0 requires ML-DSA-87.", "review (CNSA requires ML-DSA-87)") };
    },
  },
  {
    re: new RegExp(`${B}(?:ml ?kem|kyber)(?: ?(512|768|1024))?${E}`, "g"),
    make: (m, cnsa) => {
      const size = m[1] ?? "";
      const name = size ? `ML-KEM-${size}` : "ML-KEM";
      if (!cnsa) return { name, verdict: verdict("keep", size ? name : "ML-KEM-768", "Post-quantum key establishment. NIST’s default.") };
      if (size === "1024") return { name, verdict: verdict("keep", name, "Post-quantum key establishment.") };
      return { name, verdict: verdict("review", "ML-KEM-1024", "Not broken. CNSA 2.0 requires ML-KEM-1024.", "review (CNSA requires ML-KEM-1024)") };
    },
  },
  {
    re: new RegExp(`${B}hqc(?: ?(?:128|192|256))?${E}`, "g"),
    make: () => ({
      name: "HQC",
      verdict: verdict("review", "HQC once its standard is final", "Post-quantum key establishment, not yet standardized. Check again when the standard is final.", "post-quantum, not yet standardized"),
    }),
  },
  { re: new RegExp(`${B}ec ?dsa${E}`, "g"), make: (_m, cnsa) => ({ name: "ECDSA", verdict: classical(cnsa) }) },
  { re: new RegExp(`${B}ed ?dsa${E}`, "g"), make: (_m, cnsa) => ({ name: "EdDSA", verdict: classical(cnsa) }) },
  { re: new RegExp(`${B}ed ?(25519|448)${E}`, "g"), make: (m, cnsa) => ({ name: `Ed${m[1]}`, verdict: classical(cnsa) }) },
  { re: new RegExp(`${B}ec ?dhe?${E}`, "g"), make: (_m, cnsa) => ({ name: "ECDH", verdict: classical(cnsa) }) },
  { re: new RegExp(`${B}x ?(25519|448)${E}`, "g"), make: (m, cnsa) => ({ name: `X${m[1]}`, verdict: classical(cnsa) }) },
  {
    re: new RegExp(`${B}(?:curve ?25519|secp ?\\d{3} ?[rk] ?1|prime ?256 ?v ?1|brainpool[a-z0-9]*|(?:nist ?)?p ?(?:256|384|521)|ecies|ecc|elliptic curve)${E}`, "g"),
    make: (m, cnsa) => ({ name: m[0].trim().toUpperCase().replace(/ /g, "-"), verdict: classical(cnsa) }),
  },
  {
    re: new RegExp(`${B}rsa[a-z]*(?: ?(\\d{3,5}))?(?![0-9])`, "g"),
    make: (m, cnsa) => ({ name: m[1] ? `RSA-${m[1]}` : "RSA", verdict: belowMinimumOr(cnsa, m[1]) }),
  },
  {
    re: new RegExp(`${B}(?:(?:ff)?dhe?|diffie ?hellman(?: ?group)?)(?: ?(\\d{3,5}))?${E}`, "g"),
    make: (m, cnsa) => ({ name: m[1] ? `DH-${m[1]}` : "DH", verdict: belowMinimumOr(cnsa, m[1]) }),
  },
  {
    re: new RegExp(`${B}(?:dsa|elgamal)(?: ?(\\d{3,5}))?${E}`, "g"),
    make: (m, cnsa) => ({ name: m[1] ? `DSA-${m[1]}` : "DSA", verdict: belowMinimumOr(cnsa, m[1]) }),
  },
  {
    re: new RegExp(`${B}(?:3 ?des(?: ?ede3?)?|tdea|tdes|triple ?des|des ?ede3?|des|rc4|arc4|arcfour|rc2|md ?[245])${E}`, "g"),
    make: (m, cnsa) => {
      const raw = m[0].trim();
      const name = /rc|md/.test(raw) ? raw.toUpperCase().replace(/ /g, "") : raw === "des" ? "DES" : "3DES";
      /** @type {Record<string, string>} */
      const labels = { "3DES": "replace (112-bit symmetric disallowed in 2030)", RC4: "replace (prohibited in TLS)" };
      return { name, verdict: verdict("replace", "AES-256-GCM", BROKEN_NOTE, cnsa ? "replace" : (labels[name] ?? "replace")) };
    },
  },
  {
    re: new RegExp(`${B}sha ?1${E}`, "g"),
    make: (_m, cnsa) => ({
      name: "SHA-1",
      verdict: verdict("replace", "SHA-384", "Broken or too short. Not a quantum issue. Replace it now.", cnsa ? "replace" : "replace (deprecated; disallowed in FIPS modules after 2030)"),
    }),
  },
  {
    re: new RegExp(`${B}sha ?3(?: ?(224|256|384|512))?${E}`, "g"),
    make: (m, cnsa) => {
      const name = m[1] ? `SHA3-${m[1]}` : "SHA-3";
      return {
        name,
        verdict: cnsa
          ? verdict("review", SHA_NEXT, `Not broken. CNSA 2.0 requires ${SHA_NEXT}, with a narrow exception for hardware-internal integrity.`, "review (hardware-internal integrity only)")
          : verdict("keep", name, HASH_NOTE),
      };
    },
  },
  {
    re: new RegExp(`${B}sha ?(?:2 ?)?(224|256|384|512)${E}`, "g"),
    make: (m, cnsa) => {
      const name = `SHA-${m[1]}`;
      if (!cnsa || m[1] === "384" || m[1] === "512") return { name, verdict: verdict("keep", name, HASH_NOTE) };
      return { name, verdict: verdict("review", SHA_NEXT, `Not broken. CNSA 2.0 requires ${SHA_NEXT}.`, CNSA_SHA_LABEL) };
    },
  },
  {
    re: new RegExp(`${B}sha ?2${E}`, "g"),
    make: (_m, cnsa) => ({
      name: "SHA-2",
      verdict: cnsa ? verdict("review", SHA_NEXT, `Name the size. CNSA 2.0 requires ${SHA_NEXT}.`, CNSA_SHA_LABEL) : verdict("keep", "SHA-2", HASH_NOTE),
    }),
  },
  {
    re: new RegExp(`${B}sha${E}`, "g"),
    make: () => ({ name: "SHA", verdict: verdict("review", "SHA-384", "Name the SHA version. In TLS suite names, SHA alone means SHA-1.") }),
  },
  {
    re: new RegExp(`${B}aes ?(128|192|256)${E}`, "g"),
    make: (m, cnsa) => {
      const name = `AES-${m[1]}`;
      if (m[1] === "256") return { name, verdict: verdict("keep", "AES-256-GCM", KEEP_SYMMETRIC_NOTE) };
      return { name, verdict: cnsa ? verdict("review", "AES-256-GCM", "Not broken. CNSA 2.0 requires AES-256.", "review (CNSA requires AES-256)") : verdict("keep", name, "Not deprecated by NIST IR 8547. Prefer 256-bit symmetric keys.") };
    },
  },
  {
    re: new RegExp(`${B}aes${E}`, "g"),
    make: () => ({ name: "AES", verdict: verdict("review", "AES-256-GCM", "Name the key size. Prefer 256-bit symmetric keys.") }),
  },
  {
    re: new RegExp(`${B}chacha ?20${E}`, "g"),
    make: (_m, cnsa) => ({
      name: "ChaCha20",
      verdict: cnsa ? verdict("review", "AES-256-GCM", "Not broken. It is not in the CNSA 2.0 algorithm set.", "review (not in the CNSA 2.0 algorithm set)") : verdict("keep", "AES-256-GCM", KEEP_SYMMETRIC_NOTE),
    }),
  },
];

/** @param {string} text */
function normalise(text) {
  return ` ${text.toLowerCase().replace(/\+/g, " plus ").replace(/[^a-z0-9]+/g, " ")} `;
}

/**
 * Every algorithm token on the line, in the order it appears.
 * @param {string} text
 * @param {boolean} cnsa
 */
function findAlgorithms(text, cnsa) {
  let work = normalise(text);
  /** @type {{ pos: number, name: string, verdict: Verdict }[]} */
  const hits = [];
  for (const detector of DETECTORS) {
    work = work.replace(detector.re, (...args) => {
      const offset = /** @type {number} */ (args.find((arg) => typeof arg === "number"));
      const groups = args.slice(0, args.indexOf(offset)).map((arg) => (arg === undefined ? undefined : String(arg)));
      hits.push({ pos: offset, ...detector.make(/** @type {string[]} */ (groups), cnsa) });
      return " ".repeat(String(args[0]).length);
    });
  }
  return hits.sort((a, b) => a.pos - b.pos);
}

/**
 * Classify one line. Every algorithm token on the line is classified and the row takes the
 * worst verdict (replace over review over keep).
 * @param {unknown} raw
 * @param {ClassifyOptions} [opts]
 * @returns {Row | null}
 */
export function classifyLine(raw, opts = {}) {
  const text = String(raw || "").trim();
  if (!text) return null;
  const cnsa = Boolean(opts.cnsa);
  const item = text.slice(0, 180);
  const modeField = cnsa ? { mode: "cnsa-2.0" } : {};
  /** @param {string} next @param {string} note @returns {Row} */
  const unread = (next, note) => ({ item, kind: "review", label: "review", next, note, found: [], ...modeField });
  if (text.length > MAX_LINE_CHARS) {
    return unread("Split the line", `This line is longer than ${MAX_LINE_CHARS.toLocaleString("en-US")} characters, so it was not read. Split it and mark it again.`);
  }
  if (/^[A-Za-z0-9+/=]{40,}$/.test(text)) return unread("Name the algorithm", "Encoded key material. A person has to classify it.");
  const hits = findAlgorithms(text, cnsa);
  if (hits.length === 0) return unread("Name the algorithm", "Not recognised. A person has to classify it.");
  const ranked = [...hits].sort(
    (a, b) =>
      SEVERITY[b.verdict.kind] - SEVERITY[a.verdict.kind] ||
      Number(b.verdict.label !== b.verdict.kind) - Number(a.verdict.label !== a.verdict.kind) ||
      a.pos - b.pos,
  );
  const worst = ranked[0].verdict;
  const pool = worst.kind === "keep" ? hits : hits.filter((hit) => hit.verdict.kind !== "keep");
  /** @type {Row} */
  const row = {
    item,
    kind: worst.kind,
    label: worst.label,
    next: [...new Set(pool.map((hit) => hit.verdict.next))].join("; "),
    note: worst.note,
    found: hits.map((hit) => ({ name: hit.name, kind: hit.verdict.kind, label: hit.verdict.label })),
    ...modeField,
  };
  if (worst.ref) row.ref = worst.ref;
  return row;
}

/**
 * @param {string} blob
 * @param {ClassifyOptions} [opts]
 * @returns {{ rows: Row[], message: string }}
 */
export function classifyInventoryChecked(blob, opts = {}) {
  const text = String(blob || "");
  const source = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (/BEGIN [A-Z ]+KEY|BEGIN CERTIFICATE/i.test(text)) source.push(text.replace(/\s+/g, " ").slice(0, 180));
  if (source.length > MAX_INVENTORY_LINES) {
    return {
      rows: [],
      message: `This list has ${source.length.toLocaleString("en-US")} lines. The desk marks at most ${MAX_INVENTORY_LINES.toLocaleString("en-US")} lines at a time, and nothing was marked. Split the list and mark each part.`,
    };
  }
  /** @type {Row[]} */
  const rows = [];
  for (const line of source) {
    const row = classifyLine(line, opts);
    if (row) rows.push(row);
  }
  return { rows, message: "" };
}

/**
 * @param {string} blob
 * @param {ClassifyOptions} [opts]
 */
export function classifyInventory(blob, opts = {}) {
  return classifyInventoryChecked(blob, opts).rows;
}

/**
 * A React key that stays unique when the same line is pasted more than once.
 * @param {{ item: string, kind: string }} row
 * @param {number} index
 */
export function rowKey(row, index) {
  return `${index}:${row.kind}:${row.item}`;
}

/**
 * Old receipts carry rows with only kind, item and next, and they hash exactly as before.
 * A label is added only when it says more than the kind, and the mode line only in CNSA mode.
 * @param {{ kind: string, item: string, next: string, label?: string, mode?: string }[]} rows
 */
export function inventoryCanonical(rows) {
  const body = rows
    .map((row) => {
      const base = `${row.kind}\t${row.item}\t${row.next}`;
      return row.label && row.label !== row.kind ? `${base}\t${row.label}` : base;
    })
    .join("\n");
  const mode = rows.some((row) => row.mode === "cnsa-2.0") ? "\nmode: cnsa-2.0" : "";
  return `qv-pki-inventory@1${mode}\n${body}`;
}

/** @param {{ fileName: string, sha384: string, claim: string, at: string }} fields */
export function existedCanonical({ fileName, sha384, claim, at }) {
  return ["qv-existed@1", `file: ${fileName}`, `sha384: ${sha384}`, `claim: ${claim}`, `at: ${at}`].join("\n");
}

/** @param {{ room: string, sha384: string, condition: string }} fields */
export function releaseCanonical({ room, sha384, condition }) {
  return ["qv-room-release@1", `room: ${room}`, `sha384: ${sha384}`, `condition: ${condition}`].join("\n");
}
