import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("the vault store call sends a digest label, not the file, the key, or the filename", () => {
  const source = readFileSync(new URL("../src/seats/midnight/file-cabinet.tsx", import.meta.url), "utf8");
  const start = source.indexOf("async function store");
  const end = source.indexOf("async function", start + 10);
  const body = source.slice(start, end);
  assert.match(body, /evidenceDigest: digest/);
  assert.match(body, /label: "vault package"/);
  assert.equal(body.includes("ciphertext"), false);
  assert.equal(body.includes("kemSecret"), false);
  assert.equal(body.includes("vault-keys"), false);
  assert.equal(body.includes("item.name"), false);
});
