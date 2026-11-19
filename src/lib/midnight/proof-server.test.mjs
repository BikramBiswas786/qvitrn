import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_PROOF_SERVER, isLocalProofServer } from "./proof-server.mjs";

test("only localhost http is a local proof server", () => {
  assert.equal(isLocalProofServer(DEFAULT_PROOF_SERVER), true);
  assert.equal(isLocalProofServer("http://127.0.0.1:6300"), true);
  assert.equal(isLocalProofServer("https://proof.example"), false);
  assert.equal(isLocalProofServer("http://10.0.0.8:6300"), false);
  assert.equal(isLocalProofServer("not a url"), false);
});
