/** Shared rules for the three service desks. The file bytes never enter these functions. */

export const IR8547_URL = "https://doi.org/10.6028/NIST.IR.8547";
const IR8547_NOTE = "Deprecated after 2030, disallowed after 2035 (NIST IR 8547, Oct 2026).";
const BELOW_MINIMUM_NOTE = "Already below the 112-bit minimum. Replace it now.";
const KEEP_SYMMETRIC_NOTE = "Symmetric. Keep the 256-bit size.";
const BROKEN_NOTE = "Already broken or disallowed. Not a quantum issue. Replace it now.";
const CLASSICAL_NEXT = "ML-KEM-768 for keys, ML-DSA-65 for signatures";
const CLASSICAL_NEXT_CNSA = "ML-KEM-1024 for keys, ML-DSA-87 for signatures";
const SIG_NEXT = "ML-DSA-65";
const SIG_NEXT_CNSA = "ML-DSA-87";
const FN_DSA_LABEL = "post-quantum, not yet standardized (FIPS 206 draft)";
const CLASSICAL_LABEL = "replace (deprecated after 2030; disallowed after 2035)";
const CNSA_SHA_LABEL = "review (CNSA requires SHA-384/512; LMS SHA-256/192 exception)";
const DSA_NOTE = "Not approved for signing since FIPS 186-5 (2023). Verify-only for old signatures.";
const DSA_LABEL = "replace (no longer approved for signing since FIPS 186-5 on 3 Feb 2023; verify-only for old signatures)";
const MD5_NOTE = "Broken or too short. Not a quantum issue. Replace it now. (RFC 6151 §2).";
const MD5_LABEL = "replace (hash; not acceptable where collision resistance is required; next step SHA-384)";
const MD5_LABEL_CNSA = "replace (next step SHA-384)";
const FALLBACK_KEX_LABEL = "replace (fallback is not hybrid; ECDH alone is used in some sessions)";
const FALLBACK_SIG_LABEL = "replace (not hybrid: one algorithm per session)";
const DUAL_SIG_LABEL = "keep (hybrid; dual signature; RSA part deprecated after 2030)";
const DUAL_SIG_LABEL_CNSA = "review (no novel multi-algorithm certificates in NSS PKI)";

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

/** Signature-only classical algorithms point at ML-DSA, not a KEM.
 * @param {boolean} cnsa
 */
function classicalSignature(cnsa) {
  return verdict("replace", cnsa ? SIG_NEXT_CNSA : SIG_NEXT, IR8547_NOTE, cnsa ? "replace" : CLASSICAL_LABEL, IR8547_URL);
}

/** @param {string} name */
function isSignatureOnlyName(name) {
  return /^(?:DSA(?:-\d+)?|ECDSA|EdDSA|Ed25519|Ed448|RSA-PSS(?:-\d+)?)$/i.test(name);
}

/** @param {string} name */
function isKeyEstablishmentName(name) {
  if (/^RSA-PSS(?:-\d+)?$/i.test(name)) return false;
  return /^(?:ECDH|X25519|X448|DH(?:-\d+)?|RSA(?:-\d+)?|ML-KEM(?:-\d+)?|KYBER|hybrid key exchange)$/i.test(name);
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
const DUAL_GLUE = "(?: ?(?:plus|and|with|hybrid|combined|dual|composite))+";
const ML_DSA_TOKEN = "ml ?dsa(?: ?(44|65|87))?";
const RSA_TOKEN = "rsa[a-z]*(?: ?\\d{3,5})?";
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
  // Classical + PQ signature joined with +, combined with, dual, or composite (IR 8547 §3.2.2).
  {
    re: new RegExp(`${B}(?:(?:${RSA_TOKEN})${DUAL_GLUE} ?(?:${ML_DSA_TOKEN})|(?:${ML_DSA_TOKEN})${DUAL_GLUE} ?(?:${RSA_TOKEN}))${E}`, "g"),
    make: (m, cnsa) => {
      const size = /dsa ?(44|65|87)/.exec(m[0])?.[1] ?? "";
      const name = size ? `dual signature (ML-DSA-${size})` : "dual signature";
      if (size === "87") {
        return {
          name,
          verdict: cnsa
            ? verdict("review", "ML-DSA-87", "Not broken. CNSA 2.0 does not allow novel multi-algorithm certificates in NSS PKI.", DUAL_SIG_LABEL_CNSA)
            : verdict("keep", "Keep the dual signature; plan to retire RSA", "Dual signature. The RSA part is deprecated after 2030.", DUAL_SIG_LABEL),
        };
      }
      return {
        name,
        verdict: cnsa
          ? verdict("review", "ML-DSA-87", "Not broken. CNSA 2.0 requires ML-DSA-87, and NSS PKI should not use multi-algorithm certificates.", "review (ML-DSA-87 required; no novel multi-algorithm certificates in NSS PKI)")
          : verdict("keep", "Keep the dual signature; drop RSA", "Dual signature. The RSA part is deprecated after 2030 and should be dropped.", "keep (hybrid; dual signature; RSA part deprecated after 2030 - plan to drop it)"),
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
  { re: new RegExp(`${B}ec ?dsa${E}`, "g"), make: (_m, cnsa) => ({ name: "ECDSA", verdict: classicalSignature(cnsa) }) },
  { re: new RegExp(`${B}ed ?dsa${E}`, "g"), make: (_m, cnsa) => ({ name: "EdDSA", verdict: classicalSignature(cnsa) }) },
  { re: new RegExp(`${B}ed ?(25519|448)${E}`, "g"), make: (m, cnsa) => ({ name: `Ed${m[1]}`, verdict: classicalSignature(cnsa) }) },
  { re: new RegExp(`${B}ec ?dhe?${E}`, "g"), make: (_m, cnsa) => ({ name: "ECDH", verdict: classical(cnsa) }) },
  { re: new RegExp(`${B}x ?(25519|448)${E}`, "g"), make: (m, cnsa) => ({ name: `X${m[1]}`, verdict: classical(cnsa) }) },
  {
    re: new RegExp(`${B}(?:curve ?25519|secp ?\\d{3} ?[rk] ?1|prime ?256 ?v ?1|brainpool[a-z0-9]*|(?:nist ?)?p ?(?:256|384|521)|ecies|ecc|elliptic curve)${E}`, "g"),
    make: (m, cnsa) => ({ name: m[0].trim().toUpperCase().replace(/ /g, "-"), verdict: classical(cnsa) }),
  },
  {
    re: new RegExp(`${B}rsa ?pss(?: ?(\\d{3,5}))?${E}`, "g"),
    make: (m, cnsa) => {
      const name = m[1] ? `RSA-PSS-${m[1]}` : "RSA-PSS";
      if (m[1] && Number(m[1]) < 2048) {
        return { name, verdict: verdict("replace", cnsa ? SIG_NEXT_CNSA : SIG_NEXT, BELOW_MINIMUM_NOTE, cnsa ? "replace" : "replace (below the 112-bit minimum)") };
      }
      return { name, verdict: classicalSignature(cnsa) };
    },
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
    re: new RegExp(`${B}dsa(?: ?(\\d{3,5}))?${E}`, "g"),
    make: (m, cnsa) => {
      const name = m[1] ? `DSA-${m[1]}` : "DSA";
      return { name, verdict: verdict("replace", cnsa ? SIG_NEXT_CNSA : SIG_NEXT, DSA_NOTE, cnsa ? "replace" : DSA_LABEL) };
    },
  },
  {
    re: new RegExp(`${B}elgamal(?: ?(\\d{3,5}))?${E}`, "g"),
    make: (m, cnsa) => ({ name: m[1] ? `ElGamal-${m[1]}` : "ElGamal", verdict: belowMinimumOr(cnsa, m[1]) }),
  },
  {
    re: new RegExp(`${B}(?:3 ?des(?: ?ede3?)?|tdea|tdes|triple ?des|des ?ede3?|des|rc4|arc4|arcfour|rc2)${E}`, "g"),
    make: (m, cnsa) => {
      const raw = m[0].trim();
      const name = /rc/.test(raw) ? raw.toUpperCase().replace(/ /g, "") : raw === "des" ? "DES" : "3DES";
      /** @type {Record<string, string>} */
      const labels = { "3DES": "replace (112-bit symmetric disallowed in 2030)", RC4: "replace (prohibited in TLS)" };
      return { name, verdict: verdict("replace", "AES-256-GCM", BROKEN_NOTE, cnsa ? "replace" : (labels[name] ?? "replace")) };
    },
  },
  {
    re: new RegExp(`${B}md ?[245]${E}`, "g"),
    make: (m, cnsa) => {
      const name = m[0].trim().toUpperCase().replace(/ /g, "");
      return { name, verdict: verdict("replace", "SHA-384", MD5_NOTE, cnsa ? MD5_LABEL_CNSA : MD5_LABEL) };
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
 * A token is negated when it is immediately preceded by no, without, not, or excluding.
 * Parentheses become spaces during normalisation, so "(no RSA)" is treated the same way.
 * @param {string} normalised
 * @param {number} pos
 */
function isNegated(normalised, pos) {
  return /(?:^| )(?:no|without|not|excluding) $/.test(normalised.slice(0, pos));
}

/**
 * Algorithm names mentioned in a next-step string, used to drop repeats.
 * @param {string} text
 */
function nextAlgorithmNames(text) {
  return [...(text.match(/\b(?:[A-Z](?:[A-Z0-9]*-)+[A-Z0-9]+|3DES|AES|DES|DSA|FN-DSA|HQC|HSS|LMS|MD5|RC4|RSA|SHA|SLH-DSA|XMSS)\b/gi) ?? [])].map((name) => name.toUpperCase());
}

/**
 * Join next-step suggestions, dropping a later clause that only repeats an algorithm already named.
 * @param {string[]} parts
 */
function dedupeNext(parts) {
  const unique = [...new Set(parts.filter(Boolean))];
  const joined = unique.join("; ");
  const names = nextAlgorithmNames(joined);
  if (new Set(names).size === names.length) return joined;
  const seen = new Set();
  /** @type {string[]} */
  const kept = [];
  for (const clause of unique.flatMap((part) => part.split(/\s*(?:,|\bor\b|;)\s*/).map((s) => s.trim()).filter(Boolean))) {
    const fresh = nextAlgorithmNames(clause).filter((name) => !seen.has(name));
    if (fresh.length === 0) continue;
    kept.push(clause);
    for (const name of fresh) seen.add(name);
  }
  return kept.join("; ");
}

/**
 * @typedef {{ pos: number, end: number, name: string, verdict: Verdict }} Hit
 * @param {string} text
 * @param {boolean} cnsa
 * @returns {{ hits: Hit[], excluded: Hit[] }}
 */
function findAlgorithms(text, cnsa) {
  const normalised = normalise(text);
  let work = normalised;
  /** @type {Hit[]} */
  const hits = [];
  /** @type {Hit[]} */
  const excluded = [];
  for (const detector of DETECTORS) {
    work = work.replace(detector.re, (...args) => {
      const offset = /** @type {number} */ (args.find((arg) => typeof arg === "number"));
      const groups = args.slice(0, args.indexOf(offset)).map((arg) => (arg === undefined ? undefined : String(arg)));
      const hit = { pos: offset, end: offset + String(args[0]).length, ...detector.make(/** @type {string[]} */ (groups), cnsa) };
      (isNegated(normalised, offset) ? excluded : hits).push(hit);
      return " ".repeat(String(args[0]).length);
    });
  }
  hits.sort((a, b) => a.pos - b.pos);
  excluded.sort((a, b) => a.pos - b.pos);
  return { hits, excluded };
}

/**
 * True when a negation (not, no longer, disabled, removed, unused) follows a counted token,
 * and is not a leading "not RSA" exclusion of a later token.
 * @param {string} normalised
 * @param {number} end
 * @param {Hit[]} excluded
 */
function hasTrailingNegation(normalised, end, excluded) {
  const after = normalised.slice(end);
  const match = /^(?: (?:is|was|are|were))* (?:no longer|not|disabled|removed|unused)\b/.exec(after);
  if (!match) return false;
  const restStart = end + match[0].length;
  if (excluded.some((hit) => hit.pos >= end && hit.pos <= restStart + 1)) return false;
  return true;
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
  const { hits, excluded } = findAlgorithms(text, cnsa);
  const excludedNote = excluded.map((hit) => `${hit.name} was read as excluded.`).join(" ");
  if (hits.length === 0) {
    const reason = excluded.length > 0
      ? `The only named algorithms were excluded. ${excludedNote}`
      : "Not recognised. A person has to classify it.";
    return unread("Name the algorithm", reason);
  }
  const ranked = [...hits].sort(
    (a, b) =>
      SEVERITY[b.verdict.kind] - SEVERITY[a.verdict.kind] ||
      Number(b.verdict.label !== b.verdict.kind) - Number(a.verdict.label !== a.verdict.kind) ||
      a.pos - b.pos,
  );
  const worst = ranked[0].verdict;
  const pool = worst.kind === "keep" ? hits : hits.filter((hit) => hit.verdict.kind !== "keep");
  let label = worst.label;
  let note = worst.note;
  const normalised = normalise(text);
  const alternative = / fallback | alternative | instead of |(?:^| )or | negotiated /.test(normalised);
  if (alternative && worst.kind === "replace" && !cnsa && !hits.some((hit) => hit.name === "hybrid key exchange" || hit.name === "dual signature")) {
    const names = hits.map((hit) => hit.name.toUpperCase()).join(" ");
    const kex = /ECDH|X25519|X448|ML-KEM|KYBER/.test(names);
    const sig = /RSA|ECDSA|EDDSA|ED25519|ED448|ML-DSA|SLH-DSA|FN-DSA|DSA/.test(names);
    if (sig) label = FALLBACK_SIG_LABEL;
    else if (kex) label = FALLBACK_KEX_LABEL;
  }
  if (worst.kind === "keep" && excluded.length > 0) label = "keep (negated token ignored)";
  if (excludedNote) note = note ? `${note} ${excludedNote}` : excludedNote;
  if (hits.some((hit) => hasTrailingNegation(normalised, hit.end, excluded))) {
    const caution = "Read literally; check the wording.";
    if (!note.includes(caution)) note = note ? `${note} ${caution}` : caution;
  }
  const signatureOnlyLine = hits.some((hit) => isSignatureOnlyName(hit.name)) && !hits.some((hit) => isKeyEstablishmentName(hit.name));
  const nextParts = pool.map((hit) => {
    if (signatureOnlyLine && /ML-KEM/.test(hit.verdict.next)) return cnsa ? SIG_NEXT_CNSA : SIG_NEXT;
    return hit.verdict.next;
  });
  /** @type {Row} */
  const row = {
    item,
    kind: worst.kind,
    label,
    next: dedupeNext(nextParts),
    note,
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
