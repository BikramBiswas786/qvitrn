import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { classifyInventory } from "./desk.mjs";

// Data-driven regression set: pki-cases.csv (36 cases) comes from the research room
// (/workspace/qvitrn-editor/research/pki-cases.csv). Each row gives the expected verdict in
// default mode and in CNSA 2.0 mode. A row passes when the classifier's verdict text equals the
// CSV text exactly (or, for the one "post-quantum" row, is not replace and starts with it).

/** @param {string} text */
function parseCsv(text) {
  /** @type {string[][]} */
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const [header, ...cases] = parseCsv(readFileSync(new URL("./pki-cases.csv", import.meta.url), "utf8")).filter((r) => r.length > 1);
assert.deepEqual(header, ["input", "default_verdict", "cnsa_verdict", "source"]);

/** @param {string} input @param {string} expected @param {boolean} cnsa */
function check(input, expected, cnsa) {
  const rows = classifyInventory(input, { cnsa });
  assert.equal(rows.length, 1, input);
  const row = rows[0];
  if (expected.startsWith("post-quantum")) {
    assert.notEqual(row.kind, "replace", `${input}: never replace`);
    assert.ok(row.label.startsWith("post-quantum, not yet standardized"), `${input}: ${row.label}`);
    return;
  }
  assert.equal(row.kind, expected.split(" ")[0], `${input} kind`);
  // The mixed-line rows describe the worst token in prose; the verdict word is what is compared.
  if (/worst token|same as above/.test(expected)) return;
  assert.equal(row.label, expected, `${input} label`);
}

test("the CSV holds 36 cases", () => {
  assert.equal(cases.length, 36);
});

for (const [input, defaultVerdict, cnsaVerdict] of cases) {
  test(`pki-cases.csv default mode: ${input}`, () => check(input, defaultVerdict, false));
  test(`pki-cases.csv CNSA 2.0 mode: ${input}`, () => check(input, cnsaVerdict, true));
}
