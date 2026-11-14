import assert from "node:assert/strict";
import test from "node:test";
import { appendDecision, freezeOutcome, ledgerAccepts } from "../src/lib/qvitrn/vault-ledger.mjs";
import { HEDERA_FILE_MAX, VAULT_CHUNK_BYTES, VAULT_DESK_COPY_MAX, VAULT_HTTP_BODY_MAX, VAULT_MAX_PLAIN } from "../src/lib/qvitrn/vault-core.mjs";
import { findVaultPayment } from "../src/lib/qvitrn/vault-pay.mjs";

const PAYER = "0.0.11402020";
const OPERATOR = "0.0.10015230";

test("large file stays in the .qvault and is refused on the ledger", () => {
  assert.equal(ledgerAccepts(VAULT_DESK_COPY_MAX).ok, true);
  assert.equal(ledgerAccepts(HEDERA_FILE_MAX).ok, false);
  const over = ledgerAccepts(HEDERA_FILE_MAX + 1);
  assert.equal(over.ok, false);
  assert.match(over.detail, /Keep the \.qvault/);
  assert.ok(VAULT_MAX_PLAIN > HEDERA_FILE_MAX);
});

test("interrupted upload: refresh must resume at the ledger size", () => {
  const resumed = appendDecision({ size: 8192, offset: 0, chunkLength: VAULT_CHUNK_BYTES });
  assert.equal(resumed.ok, false);
  assert.equal(resumed.retry, true);
  assert.match(resumed.detail, /File is at byte 8192/);
  const next = appendDecision({ size: 8192, offset: 8192, chunkLength: VAULT_CHUNK_BYTES });
  assert.equal(next.ok, true);
  assert.equal(next.next, 8192 + VAULT_CHUNK_BYTES);
});

test("quota: one HTTP body cannot carry the whole file", () => {
  assert.equal(VAULT_HTTP_BODY_MAX, 200_000);
  assert.ok(VAULT_CHUNK_BYTES < VAULT_HTTP_BODY_MAX);
  assert.ok(HEDERA_FILE_MAX > VAULT_HTTP_BODY_MAX);
  const tooBig = appendDecision({ size: 0, offset: 0, chunkLength: VAULT_CHUNK_BYTES + 1 });
  assert.equal(tooBig.ok, false);
});

test("two tabs, one payment: the second store is refused", async () => {
  const found = await findVaultPayment({
    payer: PAYER,
    payHash: "0.0.11402020@1794346957.858491076",
    mirror: async () => ({
      transactions: [
        {
          result: "SUCCESS",
          transaction_id: "0.0.11402020-1794346957-858491076",
          transfers: [
            { account: PAYER, amount: -102_709_000 },
            { account: OPERATOR, amount: 100_000_000 },
          ],
        },
      ],
    }),
    isUsed: async () => "0.0.11409903",
  });
  assert.equal(found.ok, false);
  assert.match(found.detail, /already stored file 0.0.11409903/);
});

test("key-clear failure does not hide the file", () => {
  assert.deepEqual(freezeOutcome("SUCCESS"), { frozen: true, freezeDetail: "SUCCESS" });
  const failed = freezeOutcome("INVALID_SIGNATURE");
  assert.equal(failed.frozen, false);
  assert.equal(failed.freezeDetail, "INVALID_SIGNATURE");
});
