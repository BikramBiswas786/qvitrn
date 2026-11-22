// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_PROOF_SERVER, isLocalProofServer, writeProofServerUrl } from "./proof-server.mjs";

test("only localhost http is a local proof server", () => {
  assert.equal(isLocalProofServer(DEFAULT_PROOF_SERVER), true);
  assert.equal(isLocalProofServer("http://127.0.0.1:6300"), true);
  assert.equal(isLocalProofServer("https://proof.example"), false);
  assert.equal(isLocalProofServer("http://10.0.0.8:6300"), false);
  assert.equal(isLocalProofServer("not a url"), false);
});

test("a remote proof server URL is not stored", () => {
  const memory = new Map();
  const storage = {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
  };
  const previous = globalThis.localStorage;
  globalThis.localStorage = storage;
  try {
    assert.equal(writeProofServerUrl("https://proof.example/witnesses"), DEFAULT_PROOF_SERVER);
    assert.equal(memory.size, 0);
    assert.equal(writeProofServerUrl("http://127.0.0.1:6300"), "http://127.0.0.1:6300");
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
});
