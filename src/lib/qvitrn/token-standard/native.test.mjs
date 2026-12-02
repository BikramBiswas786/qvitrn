import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { PRETZEL } from "./pretzel.mjs";

test("Compact has no complete Pretzel verifier", () => {
  const source = readFileSync(new URL("../../../../contracts/pretzel-native.compact", import.meta.url), "utf8");
  assert.equal(source.includes("pretzel44Verify"), true);
  assert.equal(source.includes("ed25519Verify"), true);
  assert.equal(PRETZEL.compact.outcome, "native-extension-required");
  assert.equal(PRETZEL.compact.builtinCompilerResult, "unbound identifier pretzel44Verify");
  assert.equal(PRETZEL.compact.verifiesPretzelSignature, false);
  assert.equal(PRETZEL.compact.hybrid64Instructions, 3168);
  assert.equal(PRETZEL.compact.row256Instructions, 11523);
});
