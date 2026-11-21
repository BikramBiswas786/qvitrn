// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";
import { seatFromPath, seatPath } from "./route.ts";

test("no seat in the address is the Hedera public face", () => {
  for (const p of ["/", "/seal", "/verify", "/vault", "/swap", "/start", "/products", "/demos", "/recovery", "/action-guard", "/guide", "/midnightish", "/starknetx"]) {
    assert.equal(seatFromPath(p), "hedera", p);
  }
});

test("prefixed addresses belong to their own seat only", () => {
  assert.equal(seatFromPath("/midnight"), "midnight");
  assert.equal(seatFromPath("/midnight/seal"), "midnight");
  assert.equal(seatFromPath("/starknet"), "starknet");
  assert.equal(seatFromPath("/starknet/start"), "starknet");
  assert.equal(seatFromPath("/action-guard/desk/midnight"), "midnight");
  assert.equal(seatFromPath("/action-guard/desk/starknet"), "starknet");
  assert.equal(seatFromPath("/action-guard/desk/hedera"), "hedera");
});

test("seatPath keeps Hedera unprefixed", () => {
  assert.equal(seatPath("hedera", "seal"), "/seal");
  assert.equal(seatPath("midnight", "seal"), "/midnight/seal");
  assert.equal(seatPath("starknet"), "/starknet");
});
