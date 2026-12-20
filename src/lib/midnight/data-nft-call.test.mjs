import assert from "node:assert/strict";
import test from "node:test";
import { askStars, buyPlan, claimPlan, colorOutcome, CONTRACT_ADDRESS } from "./data-nft-call.mjs";

test("ask is 1, 2, or 3 tNIGHT in STAR", () => {
  assert.equal(askStars(1), 1_000_000);
  assert.equal(askStars(3), 3_000_000);
  assert.throws(() => askStars(4));
  assert.throws(() => askStars(0));
});

test("buy pays the ask into the contract", () => {
  const plan = buyPlan(7, 2);
  assert.equal(plan.circuit, "buy");
  assert.equal(plan.stars, 2_000_000);
  assert.match(plan.effect, /receiveUnshielded/);
  assert.equal(plan.walletVisibleWithoutColorMint, false);
});

test("claim pays the stored seller", () => {
  const plan = claimPlan(7, 2, "mn_addr_preview1seller");
  assert.equal(plan.circuit, "claim");
  assert.equal(plan.stars, 2_000_000);
  assert.match(plan.effect, /sendUnshielded/);
});

test("public mode is not wallet-visible without a deployed address", () => {
  assert.equal(CONTRACT_ADDRESS, null);
  const outcome = colorOutcome(2);
  assert.equal(outcome.walletVisible, false);
  assert.equal(outcome.plaintextOnLedger, false);
  assert.match(outcome.sentence, /not minted|did not run/);
});

test("hybrid cell is ciphertext, not the plaintext file", () => {
  const outcome = colorOutcome(1, { cellPosted: true });
  assert.equal(outcome.ciphertextOnLedger, true);
  assert.equal(outcome.plaintextOnLedger, false);
  assert.match(outcome.sentence, /plaintext file/);
});
