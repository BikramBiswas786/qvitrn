import assert from "node:assert/strict";
import test from "node:test";
import * as desk from "./desk.mjs";

// Regression set for the PKI desk classifier (P0 item 3).
// Cases 1-11 are the ones reproduced in the tech audit against main 4d39887.
// CNSA 2.0 mode is a normal toggle (the cnsa option). Default mode is what you get without it.

const DEFAULT = {};
const CNSA = { cnsa: true };
const IR_TEXT = "Deprecated after 2030, disallowed after 2035 (NIST IR 8547, Oct 2026)";

/** @param {string} line @param {import("./desk.mjs").ClassifyOptions} [opts] */
function one(line, opts = DEFAULT) {
  const rows = desk.classifyInventory(line, opts);
  assert.equal(rows.length, 1, `expected one row for ${JSON.stringify(line)}`);
  return rows[0];
}
/** @param {{ label?: string, kind: string }} row */
const verdict = (row) => row.label ?? row.kind;

// ---- audit cases (default mode) ------------------------------------------------------------

test("audit 1: RSA-2048 + ML-DSA-65 is a dual signature (IR 8547 §3.2.2)", () => {
  const row = one("RSA-2048 + ML-DSA-65");
  assert.equal(row.kind, "keep");
  assert.equal(verdict(row), "keep (hybrid; dual signature; RSA part deprecated after 2030 - plan to drop it)");
  assert.match(row.note, /deprecated after 2030/);
  assert.match(row.note, /should be dropped/);
  const cnsa = one("RSA-2048 + ML-DSA-65", CNSA);
  assert.equal(cnsa.kind, "review");
  assert.equal(verdict(cnsa), "review (ML-DSA-87 required; no novel multi-algorithm certificates in NSS PKI)");
});

test("audit 2: ECDSA with AES-256 is replace, not keep", () => {
  assert.equal(one("ECDSA-P256 with AES-256").kind, "replace");
});

test("audit 3: TLS_ECDHE_RSA_WITH_AES256_GCM_SHA384 is replace, not keep", () => {
  assert.equal(one("TLS_ECDHE_RSA_WITH_AES256_GCM_SHA384").kind, "replace");
});

test("audit 4: AES-128 beside ML-KEM-768 is read, and CNSA mode flags it", () => {
  // pki-cases.csv: NIST IR 8547 Table 6 does not deprecate AES-128, so default mode keeps it.
  const row = one("AES-128 with ML-KEM-768");
  assert.equal(row.kind, "keep");
  assert.deepEqual(row.found.map((hit) => hit.name), ["AES-128", "ML-KEM-768"]);
  assert.equal(one("AES-128 with ML-KEM-768", CNSA).kind, "review");
});

test("audit 5: SHA-1 on RSA-2048 certificates keeps the RSA finding", () => {
  const row = one("SHA-1 (RSA-2048 certs)");
  assert.equal(row.kind, "replace");
  assert.match(row.next, /ML-KEM|ML-DSA/);
  assert.match(row.next, /SHA-384/);
});

test("audit 6: FN-DSA is a post-quantum signature and is never replace", () => {
  const row = one("FN-DSA");
  assert.notEqual(row.kind, "replace");
  assert.equal(verdict(row), "post-quantum, not yet standardized (FIPS 206 draft)");
});

test("audit 7: Falcon gets the same label as FN-DSA", () => {
  for (const name of ["Falcon", "Falcon-512", "Falcon-1024"]) {
    const row = one(name);
    assert.notEqual(row.kind, "replace", name);
    assert.equal(verdict(row), "post-quantum, not yet standardized (FIPS 206 draft)", name);
  }
});

test("audit 8: SHA-2 family hashes are recognised, not 'not recognised'", () => {
  for (const name of ["SHA-256", "SHA-512", "SHA3-256", "SHA-2"]) {
    const row = one(name);
    assert.equal(row.kind, "keep", name);
    assert.doesNotMatch(row.note, /Not recognised/, name);
  }
});

test("audit 9: 3DES and RC4 are replace now, not 'not recognised'", () => {
  for (const name of ["3DES", "Triple DES", "TDES", "RC4", "DES"]) {
    const row = one(name);
    assert.equal(row.kind, "replace", name);
    assert.doesNotMatch(row.note, /Not recognised/, name);
  }
});

test("audit 10: Ed448 is replace, LMS and XMSS are keep", () => {
  assert.equal(one("Ed448").kind, "replace");
  assert.equal(one("LMS").kind, "keep");
  assert.equal(one("XMSS").kind, "keep");
});

test("audit 11: ML-KEM-1024 and ML-DSA-87 are not shown a downgrade", () => {
  assert.equal(one("ML-KEM-1024").kind, "keep");
  assert.equal(one("ML-KEM-1024").next, "ML-KEM-1024");
  assert.equal(one("ML-DSA-87").kind, "keep");
  assert.equal(one("ML-DSA-87").next, "ML-DSA-87");
});

test("audit 12: RSA-1024 is already below the minimum, not the 2030/2035 note", () => {
  const row = one("RSA-1024");
  assert.equal(row.kind, "replace");
  assert.doesNotMatch(row.note, /2035/);
  assert.match(row.note, /now/i);
});

// ---- default-mode requirements -------------------------------------------------------------

test("default mode: SLH-DSA, LMS and XMSS are keep", () => {
  for (const name of ["SLH-DSA", "SPHINCS+", "LMS", "XMSS"]) assert.equal(one(name).kind, "keep", name);
});

test("default mode: X25519MLKEM768 is 'keep (hybrid)'", () => {
  for (const name of ["X25519MLKEM768", "X25519 + ML-KEM-768", "SecP256r1MLKEM768"]) {
    const row = one(name);
    assert.equal(row.kind, "keep", name);
    assert.equal(verdict(row), "keep (hybrid)", name);
  }
});

test("default mode: a classical certificate next to a hybrid key exchange is still replace", () => {
  assert.equal(one("X25519MLKEM768 with an RSA-2048 certificate").kind, "replace");
});

test("a fallback or alternative is not a hybrid: worst token wins (IR 8547 §3.2)", () => {
  const fallbacks = [
    "ECDH P-256 as fallback for ML-KEM-768",
    "ECDH P-256 or ML-KEM-768",
    "ECDH P-256 as an alternative to ML-KEM-768",
    "ML-KEM-768 instead of ECDH P-256",
  ];
  for (const line of fallbacks) {
    const row = one(line);
    assert.equal(row.kind, "replace", line);
    assert.notEqual(verdict(row), "keep (hybrid)", line);
    assert.equal(one(line, CNSA).kind, "replace", `${line} in CNSA mode`);
  }
});

test("real hybrids stay keep (hybrid) in default mode", () => {
  const hybrids = [
    "X25519MLKEM768",
    "ECDH+ML-KEM",
    "hybrid ECDH P-256 + ML-KEM-768",
    "ECDH P-256 combined with ML-KEM-768",
  ];
  for (const line of hybrids) {
    const row = one(line);
    assert.equal(row.kind, "keep", line);
    assert.equal(verdict(row), "keep (hybrid)", line);
  }
  assert.equal(one("hybrid ECDH P-256 + ML-KEM-768", CNSA).kind, "review");
  assert.equal(one("ECDH P-256 combined with ML-KEM-768", CNSA).kind, "review");
});

test("MD5 is replace and the next step is SHA-384, not AES-256-GCM", () => {
  for (const opts of [DEFAULT, CNSA]) {
    const row = one("MD5", opts);
    assert.equal(row.kind, "replace");
    assert.equal(row.next, "SHA-384");
    assert.doesNotMatch(row.next, /AES/);
    assert.match(row.note, /RFC 6151 §2/);
  }
  assert.equal(verdict(one("MD5")), "replace (hash; not acceptable where collision resistance is required; next step SHA-384)");
  assert.equal(verdict(one("MD5", CNSA)), "replace (next step SHA-384)");
});

test("DSA of any size is replace under FIPS 186-5, not the 2030 deprecation", () => {
  for (const name of ["DSA", "DSA-1024", "DSA-2048", "DSA-3072"]) {
    for (const opts of [DEFAULT, CNSA]) {
      const row = one(name, opts);
      assert.equal(row.kind, "replace", name);
      assert.match(row.note, /FIPS 186-5/, name);
      assert.match(row.note, /[Vv]erify-only/, name);
      assert.doesNotMatch(row.note, /deprecated after 2030/, name);
      assert.doesNotMatch(row.label, /deprecated after 2030/, name);
    }
    assert.equal(verdict(one(name)), "replace (no longer approved for signing since FIPS 186-5 on 3 Feb 2023; verify-only for old signatures)", name);
  }
});

test("DSA and other signature-only algorithms suggest ML-DSA, not a KEM", () => {
  for (const name of ["DSA", "DSA-1024", "DSA-2048", "DSA-3072", "ECDSA", "ECDSA P-256", "EdDSA", "Ed25519", "Ed448", "RSA-PSS", "RSA-PSS-2048"]) {
    const row = one(name);
    assert.equal(row.next, "ML-DSA-65", name);
    assert.doesNotMatch(row.next, /ML-KEM/, name);
    const cnsa = one(name, CNSA);
    assert.equal(cnsa.next, "ML-DSA-87", `${name} in CNSA mode`);
    assert.doesNotMatch(cnsa.next, /ML-KEM/, `${name} in CNSA mode`);
  }
  assert.match(one("RSA-2048").next, /ML-KEM-768/);
  assert.match(one("RSA-2048").next, /ML-DSA-65/);
  assert.match(one("ECDH P-256").next, /ML-KEM/);
});

test("a trailing negation keeps the token and asks the reader to check the wording", () => {
  for (const line of ["RSA-2048 is not used", "RSA not used", "RSA disabled", "RSA no longer used", "RSA-2048 removed", "RSA unused"]) {
    const row = one(line);
    assert.equal(row.kind, "replace", line);
    assert.match(row.note, /Read literally; check the wording\./, line);
  }
  const excluded = one("ML-KEM-1024 (no RSA)");
  assert.equal(excluded.kind, "keep");
  assert.doesNotMatch(excluded.note, /Read literally; check the wording/);
  assert.match(excluded.note, /RSA was read as excluded/);
  const leading = one("ML-KEM-1024 not RSA");
  assert.equal(leading.kind, "keep");
  assert.doesNotMatch(leading.note, /Read literally; check the wording/);
});

test("negated tokens are not counted for the verdict", () => {
  const a = one("ML-KEM-1024 (no RSA)");
  assert.equal(a.kind, "keep");
  assert.equal(verdict(a), "keep (negated token ignored)");
  assert.match(a.note, /RSA was read as excluded/);
  assert.equal(verdict(one("ML-KEM-1024 (no RSA)", CNSA)), "keep (negated token ignored)");
  const b = one("ML-KEM-768 without RSA");
  assert.equal(b.kind, "keep");
  assert.equal(verdict(b), "keep (negated token ignored)");
  assert.match(b.note, /RSA was read as excluded/);
  const c = one("ML-KEM-768 without RSA", CNSA);
  assert.equal(c.kind, "review");
  assert.equal(verdict(c), "review (CNSA requires ML-KEM-1024)");
  assert.match(c.note, /RSA was read as excluded/);
  assert.equal(c.next, "ML-KEM-1024");
  for (const line of ["ML-KEM-1024 not RSA", "ML-KEM-1024 excluding RSA"]) {
    assert.equal(one(line).kind, "keep", line);
    assert.match(one(line).note, /RSA was read as excluded/, line);
  }
});

test("RSA-2048 + ML-DSA-87 is a dual signature; a negotiated or is not", () => {
  const row = one("RSA-2048 + ML-DSA-87");
  assert.equal(row.kind, "keep");
  assert.equal(verdict(row), "keep (hybrid; dual signature; RSA part deprecated after 2030)");
  assert.equal(verdict(one("RSA-2048 + ML-DSA-87", CNSA)), "review (no novel multi-algorithm certificates in NSS PKI)");
  const negotiated = one("RSA-2048 or ML-DSA-65 (negotiated)");
  assert.equal(negotiated.kind, "replace");
  assert.equal(verdict(negotiated), "replace (not hybrid: one algorithm per session)");
  assert.equal(one("ECDSA-P256 with AES-256").kind, "replace");
  const fallback = one("ECDH P-256 as fallback for ML-KEM-768");
  assert.equal(fallback.kind, "replace");
  assert.equal(verdict(fallback), "replace (fallback is not hybrid; ECDH alone is used in some sessions)");
});

test("a next step never lists the same algorithm twice", async () => {
  const { readFileSync } = await import("node:fs");
  const alg = /\b(?:[A-Z](?:[A-Z0-9]*-)+[A-Z0-9]+|3DES|AES|DES|DSA|FN-DSA|HQC|HSS|LMS|MD5|RC4|RSA|SHA|SLH-DSA|XMSS)\b/gi;
  const names = (/** @type {string} */ next) => (next.match(alg) ?? []).map((n) => n.toUpperCase());
  const lines = readFileSync(new URL("./pki-cases.csv", import.meta.url), "utf8")
    .split("\n")
    .slice(1)
    .map((line) => line.split(",")[0])
    .filter(Boolean)
    .concat(["SHA-1 and MD5", "RSA-2048 + ML-DSA-65"]);
  for (const line of lines) {
    for (const opts of [DEFAULT, CNSA]) {
      const row = one(line, opts);
      const seen = names(row.next);
      assert.equal(seen.length, new Set(seen).size, `${line} ${opts === CNSA ? "CNSA" : "default"}: ${row.next}`);
    }
  }
  assert.equal(one("SHA-1 and MD5").next, "SHA-384");
  assert.doesNotMatch(one("RSA-2048 + ML-DSA-65", CNSA).next, /ML-DSA-87.*ML-DSA-87/);
});

test("worst token wins in TLS suites with any classical-only key exchange or signature", () => {
  const suites = [
    "TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384",
    "TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305_SHA256",
    "TLS_DHE_RSA_WITH_AES_256_GCM_SHA384",
    "TLS_RSA_WITH_AES_256_CBC_SHA256",
    "ECDHE-ECDSA-AES256-GCM-SHA384",
  ];
  for (const suite of suites) assert.equal(one(suite).kind, "replace", suite);
});

test("worst token wins on mixed lines", () => {
  assert.equal(one("ML-KEM-768 and AES-256 and SHA-1").kind, "replace");
  assert.equal(one("ML-KEM-768 and AES-128", CNSA).kind, "review");
  assert.equal(one("ML-KEM-768 and SHA").kind, "review");
  assert.equal(one("ML-KEM-768 and AES-256-GCM").kind, "keep");
});

test("RSA, ECDSA, EdDSA and ECDH rows use the IR 8547 text and link", () => {
  for (const name of ["RSA-2048", "RSA-4096", "ECDSA P-256", "Ed25519", "ECDH P-384"]) {
    const row = one(name);
    assert.equal(row.kind, "replace", name);
    assert.ok(row.note.includes(IR_TEXT), `${name}: ${row.note}`);
    assert.equal(row.ref, "https://doi.org/10.6028/NIST.IR.8547", name);
  }
});

test("existing classic cases still hold", () => {
  for (const name of ["DH-2048", "DSA", "SHA-1", "MD5"]) assert.equal(one(name).kind, "replace", name);
  assert.equal(one("AES-128-GCM").kind, "keep");
  assert.equal(one("AES-256-GCM").kind, "keep");
  assert.equal(one("ML-KEM-768").kind, "keep");
  assert.equal(one("ML-DSA-65").kind, "keep");
  assert.equal(one("some unknown thing").kind, "review");
});

test("default mode is the default, and CNSA mode is an explicit choice", () => {
  assert.equal(one("ML-KEM-768").kind, "keep");
  assert.equal(one("ML-KEM-768", { cnsa: false }).kind, "keep");
  assert.equal(one("ML-KEM-768", { cnsa: true }).kind, "review");
  assert.equal(one("ML-KEM-768").mode, undefined);
  assert.equal(one("ML-KEM-768", CNSA).mode, "cnsa-2.0");
});

// ---- CNSA 2.0 mode (flag forced on) ---------------------------------------------------------

test("CNSA mode: the larger parameter sizes are keep", () => {
  for (const name of ["ML-KEM-1024", "ML-DSA-87", "AES-256", "AES-256-GCM", "SHA-384", "SHA-512"]) {
    assert.equal(one(name, CNSA).kind, "keep", name);
  }
});

test("CNSA mode: LMS SHA-256/192 is the recommended set", () => {
  assert.equal(verdict(one("LMS SHA-256/192", CNSA)), "keep (firmware/software signing only; recommended set)");
});

test("CNSA mode: the smaller sizes are review (not broken)", () => {
  for (const name of ["ML-KEM-768", "ML-DSA-65", "AES-128", "SHA-256"]) {
    const row = one(name, CNSA);
    assert.equal(row.kind, "review", name);
    assert.match(row.note, /not broken/i, name);
  }
});

test("CNSA mode: SLH-DSA is 'replace (not approved in NSS)'", () => {
  const row = one("SLH-DSA", CNSA);
  assert.equal(row.kind, "replace");
  assert.equal(verdict(row), "replace (not approved for any use in NSS)");
});

test("CNSA mode: LMS and XMSS are 'keep (firmware/software signing only)'", () => {
  for (const name of ["LMS", "XMSS"]) {
    const row = one(name, CNSA);
    assert.equal(row.kind, "keep", name);
    assert.equal(verdict(row), "keep (firmware/software signing only)", name);
  }
});

test("CNSA mode: FN-DSA is replace (NSA does not plan to add it); default mode never replaces it", () => {
  const row = one("FN-DSA", CNSA);
  assert.equal(row.kind, "replace");
  assert.equal(verdict(row), "replace (NSA does not plan to add FN-DSA)");
  assert.notEqual(one("Falcon-512").kind, "replace");
});

test("HashML-DSA is keep in default mode and review in CNSA mode", () => {
  assert.equal(one("HashML-DSA-87").kind, "keep");
  assert.equal(verdict(one("HashML-DSA-87", CNSA)), "review (not allowed in CNSA 2.0 at present)");
});

test("CNSA mode: HSS and XMSS^MT are replace (multi-tree)", () => {
  for (const name of ["HSS", "XMSS^MT", "XMSSMT"]) {
    const row = one(name, CNSA);
    assert.equal(row.kind, "replace", name);
    assert.match(row.note, /multi-tree/i, name);
  }
});

test("default mode: HSS and XMSS^MT are unchanged (keep)", () => {
  for (const name of ["HSS", "XMSS^MT"]) assert.equal(one(name).kind, "keep", name);
});

test("CNSA mode: X25519MLKEM768 is review", () => {
  assert.equal(one("X25519MLKEM768", CNSA).kind, "review");
});

test("CNSA mode: classical algorithms stay replace and name the CNSA sizes", () => {
  const row = one("RSA-3072", CNSA);
  assert.equal(row.kind, "replace");
  assert.match(row.next, /ML-KEM-1024/);
  assert.match(row.next, /ML-DSA-87/);
});

test("CNSA mode changes the signed text, default mode does not", () => {
  const rows = desk.classifyInventory("ML-KEM-1024", CNSA);
  assert.match(desk.inventoryCanonical(rows), /\nmode: cnsa-2\.0\n/);
  const plain = desk.classifyInventory("ML-KEM-1024", DEFAULT);
  assert.doesNotMatch(desk.inventoryCanonical(plain), /mode:/);
  assert.equal(desk.inventoryCanonical(plain), "qv-pki-inventory@1\nkeep\tML-KEM-1024\tML-KEM-1024");
});

// ---- input cap and row keys ----------------------------------------------------------------

test("input over about 2,000 lines is refused with a clear message", () => {
  const blob = Array.from({ length: 2001 }, (_, i) => `RSA-2048 host ${i}`).join("\n");
  const checked = desk.classifyInventoryChecked(blob);
  assert.deepEqual(checked.rows, []);
  assert.match(checked.message, /2,000/);
  assert.match(checked.message, /2,001/);
  const ok = desk.classifyInventoryChecked(Array.from({ length: 2000 }, (_, i) => `RSA-2048 host ${i}`).join("\n"));
  assert.equal(ok.rows.length, 2000);
  assert.equal(ok.message, "");
});

test("duplicate lines get distinct row keys", () => {
  const rows = desk.classifyInventory("RSA-2048\nRSA-2048\nRSA-2048");
  assert.equal(rows.length, 3);
  const keys = rows.map((row, index) => desk.rowKey(row, index));
  assert.equal(new Set(keys).size, 3);
});

test("pasted key material is not matched on random base64", () => {
  const b64 = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA/des/dh/rc4/MIIBIjANBgkqhkiG9w0B";
  const rows = desk.classifyInventory(b64);
  assert.equal(rows[0].kind, "review");
});

// ---- copy rules for desk 1 -----------------------------------------------------------------

// Banned phrases from copy-deck.md (whole words, so "certificate" in a negation is fine).
const BANNED = [
  /\bpost-quantum timestamp\b/i, /\btrusted timestamp\b/i, /\bqualified timestamp\b/i,
  /\blegal proof\b/i, /\bproves when it was created\b/i, /\bgap in the market\b/i,
  /\bnotarised\b/i, /\bnotarized\b/i, /\bcertified\b/i, /\bcertify\b/i,
];

test("desk 1 copy never says audit or CERT-In", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (/** @type {string} */ path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const siteMap = read("../../components/site/site-map.ts");
  const tile = /\{ to: "\/hub\/pki"[^\n]*/.exec(siteMap)?.[0] ?? "";
  assert.ok(tile.length > 0, "the desk 1 tile is in site-map.ts");
  const sources = /** @type {[string, string][]} */ ([
    ["hub.pki.tsx", read("../../routes/hub.pki.tsx")],
    ["desk.mjs", read("./desk.mjs")],
    ["desk 1 tile", tile],
  ]);
  for (const [name, text] of sources) {
    assert.doesNotMatch(text, /audit/i, `${name} must not say audit`);
    assert.doesNotMatch(text, /cert-?in/i, `${name} must not mention CERT-In`);
    for (const phrase of BANNED) assert.doesNotMatch(text, phrase, `${name} must not say ${phrase}`);
  }
  // Every verdict string the classifier prints for the CSV inputs, in both modes.
  const inputs = read("./pki-cases.csv").split("\n").slice(1).map((line) => line.split(",")[0]).join("\n");
  for (const cnsa of [false, true]) {
    assert.doesNotMatch(JSON.stringify(desk.classifyInventory(inputs, { cnsa })), /audit|cert-?in/i);
    for (const phrase of BANNED) assert.doesNotMatch(JSON.stringify(desk.classifyInventory(inputs, { cnsa })), phrase);
  }
});

test("desk 1 uses the agreed advisory wording", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (/** @type {string} */ path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const route = read("../../routes/hub.pki.tsx");
  assert.match(route, /it does not prove compliance\./);
  assert.match(route, /It is an advisory list\. It does not prove compliance\./);
  assert.match(read("../../components/site/site-map.ts"), /It is advisory, not an HSM or a certificate\./);
});

test("desk 1 re-marks on a mode change and meets the a11y notes", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync(new URL("../../routes/hub.pki.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(route, /role="radiogroup"/);
  assert.doesNotMatch(route, /aria-label="Mode"/);
  assert.match(route, /aria-describedby="pki-cnsa-help"/);
  assert.match(route, /id="pki-cnsa-help"/);
  assert.match(route, /<span className="sr-only"> \(opens in a new tab\)<\/span>/);
  assert.match(route, /Mode changed to \$\{modeName\}\. The list was marked again\./);
  assert.match(route, /function setMode\(next: boolean\)/);
  assert.match(route, /setSigned\(false\)/);
});
