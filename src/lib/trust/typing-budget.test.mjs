// Regression for the `any` reduction: byte/text helpers stay typed, and the `any` budget does not grow back.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("../../", import.meta.url).pathname;
/** @param {string} dir @returns {string[]} */
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}
const files = walk(root).filter((path) => /\.(mjs|ts|tsx)$/.test(path) && !path.endsWith("routeTree.gen.ts"));

test("byte and text helpers are typed, and the any budget holds", () => {
  let jsdocAny = 0;
  let tsAny = 0;
  for (const path of files) {
    const text = readFileSync(path, "utf8");
    assert.doesNotMatch(text, /@param \{any\} \[(bytes|text|value)\] \*\/\nfunction (b64|unb64|unhex)\(/, `${path} has an untyped helper`);
    if (path.endsWith(".mjs")) jsdocAny += (text.match(/\{any\}/g) ?? []).length;
    else tsAny += (text.match(/: any\b|as any\b|<any>/g) ?? []).length;
  }
  assert.ok(jsdocAny <= 1185, `JSDoc any count grew to ${jsdocAny}`);
  assert.ok(tsAny <= 5, `TypeScript any count grew to ${tsAny}`);
});
