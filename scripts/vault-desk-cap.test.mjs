import test from "node:test";
import assert from "node:assert/strict";
import { appendDecision, ledgerAccepts } from "../src/lib/qvitrn/vault-ledger.mjs";
import { VAULT_DESK_COPY_MAX, VAULT_CHUNK_BYTES } from "../src/lib/qvitrn/vault-core.mjs";

test("desk copy cap is 12 append pieces", () => {
  assert.equal(VAULT_DESK_COPY_MAX, 12 * VAULT_CHUNK_BYTES);
});

test("ledgerAccepts refuses a package over the desk copy cap", () => {
  assert.equal(ledgerAccepts(VAULT_DESK_COPY_MAX).ok, true);
  const over = ledgerAccepts(VAULT_DESK_COPY_MAX + 1);
  assert.equal(over.ok, false);
  assert.match(over.detail, /desk-paid copy/);
});

test("appendDecision stops at the desk cap", () => {
  const last = VAULT_DESK_COPY_MAX - VAULT_CHUNK_BYTES;
  assert.equal(appendDecision({ size: last, offset: last, chunkLength: VAULT_CHUNK_BYTES, max: VAULT_DESK_COPY_MAX }).ok, true);
  const past = appendDecision({ size: VAULT_DESK_COPY_MAX, offset: VAULT_DESK_COPY_MAX, chunkLength: 1, max: VAULT_DESK_COPY_MAX });
  assert.equal(past.ok, false);
  assert.equal(past.retry, false);
});
