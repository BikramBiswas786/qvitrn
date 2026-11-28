import assert from "node:assert/strict";
import test from "node:test";
import * as desk from "./desk.mjs";

// Regression set for the PKI desk classifier (P0 item 3).
// Cases 1-11 are the ones reproduced in the tech audit against main 4d39887.
// CNSA 2.0 mode is behind the PKI_CNSA_MODE flag, which is off by default, so the CNSA
// cases below force the flag on through the options argument.

const DEFAULT = {};
const CNSA = { cnsa: true, cnsaFlag: true };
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

test("audit 1: a hybrid that still uses RSA is replace, not keep", () => {
  const row = one("RSA-2048 + ML-DSA-65");
  assert.equal(row.kind, "replace");
});

test("audit 2: ECDSA with AES-256 is replace, not keep", () => {
  assert.equal(one("ECDSA-P256 with AES-256").kind, "replace");
});

test("audit 3: TLS_ECDHE_RSA_WITH_AES256_GCM_SHA384 is replace, not keep", () => {
  assert.equal(one("TLS_ECDHE_RSA_WITH_AES256_GCM_SHA384").kind, "replace");
});

test("audit 4: AES-128 beside ML-KEM-768 is not silently keep", () => {
  const row = one("AES-128 with ML-KEM-768");
  assert.equal(row.kind, "review");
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
  assert.equal(verdict(row), "PQ, not yet standardized (FIPS 206 draft)");
});

test("audit 7: Falcon gets the same label as FN-DSA", () => {
  for (const name of ["Falcon", "Falcon-512", "Falcon-1024"]) {
    const row = one(name);
    assert.notEqual(row.kind, "replace", name);
    assert.equal(verdict(row), "PQ, not yet standardized (FIPS 206 draft)", name);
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
  assert.equal(one("ML-KEM-768 and AES-128").kind, "review");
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
  assert.equal(one("AES-128-GCM").kind, "review");
  assert.equal(one("AES-256-GCM").kind, "keep");
  assert.equal(one("ML-KEM-768").kind, "keep");
  assert.equal(one("ML-DSA-65").kind, "keep");
  assert.equal(one("some unknown thing").kind, "review");
});

test("a CNSA request is ignored while the flag is off", () => {
  const row = one("ML-KEM-768", { cnsa: true, cnsaFlag: false });
  assert.equal(row.kind, "keep");
});

// ---- CNSA 2.0 mode (flag forced on) ---------------------------------------------------------

test("CNSA mode: the larger parameter sizes are keep", () => {
  for (const name of ["ML-KEM-1024", "ML-DSA-87", "AES-256", "AES-256-GCM", "SHA-384", "SHA-512"]) {
    assert.equal(one(name, CNSA).kind, "keep", name);
  }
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
  assert.equal(verdict(row), "replace (not approved in NSS)");
});

test("CNSA mode: LMS and XMSS are 'keep (firmware/software signing only)'", () => {
  for (const name of ["LMS", "XMSS"]) {
    const row = one(name, CNSA);
    assert.equal(row.kind, "keep", name);
    assert.equal(verdict(row), "keep (firmware/software signing only)", name);
  }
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
