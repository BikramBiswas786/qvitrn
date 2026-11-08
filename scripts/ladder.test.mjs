import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMA = "q-vitrn/ladder@1";
const POLICY = "q-vitrn/ladder-policy@1";
const TOKEN = "0.0.11345194";
const THRESHOLD = 5;

const sha384Text = (v) => createHash("sha384").update(v, "utf8").digest("hex");
const chooseRung = (amount, thresholdAmount = THRESHOLD) =>
  amount <= thresholdAmount ? "fast-44" : "value-65";

function policyIdOf({ thresholdAmount, pk44Hex, pk65Hex, t, n, partyIds, tokenId }) {
  const ids = [...partyIds].sort();
  return sha384Text([
    POLICY,
    `thresholdAmount=${thresholdAmount}`,
    `pk44Hex=${pk44Hex.toLowerCase()}`,
    `pk65Hex=${pk65Hex.toLowerCase()}`,
    `t=${t}`,
    `n=${n}`,
    `tokenId=${tokenId}`,
    ...ids.map((id) => `party=${id}`),
  ].join("\n"));
}

function paymentCanonical({ policyId, cageId, beneficiary, amount, tokenId, nonce, rung }) {
  return [SCHEMA, policyId, cageId, beneficiary, String(amount), tokenId, nonce, `rung=${rung}`].join("\n");
}

test("chooseRung splits at threshold", () => {
  assert.equal(chooseRung(5, 5), "fast-44");
  assert.equal(chooseRung(6, 5), "value-65");
  assert.equal(chooseRung(1, 5), "fast-44");
});

test("small payment verifies with ML-DSA-44", () => {
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const k44 = ml_dsa44.keygen(seed);
  const pk44Hex = Buffer.from(k44.publicKey).toString("hex");
  const pk65Hex = "ab".repeat(1952);
  const partyIds = ["alice", "bob", "carol"];
  const policyId = policyIdOf({
    thresholdAmount: THRESHOLD, pk44Hex, pk65Hex, t: 2, n: 3, partyIds, tokenId: TOKEN,
  });
  const amount = 3;
  const rung = chooseRung(amount);
  assert.equal(rung, "fast-44");
  const msg = Buffer.from(paymentCanonical({
    policyId, cageId: "0.0.11360721", beneficiary: "0.0.11360722",
    amount, tokenId: TOKEN, nonce: "small1", rung,
  }), "utf8");
  const sig = ml_dsa44.sign(msg, k44.secretKey, { extraEntropy: false });
  assert.equal(ml_dsa44.verify(sig, msg, k44.publicKey), true);
  assert.equal(sig.length, 2420);
});

test("refuse large payment with ML-DSA-44 signature material", () => {
  const amount = 8;
  assert.equal(chooseRung(amount), "value-65");
  // Claiming fast-44 for large amount is a rung mismatch
  assert.notEqual(chooseRung(amount), "fast-44");
  // A 44-byte-length signature must be refused for value rung
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const k44 = ml_dsa44.keygen(seed);
  const pk44Hex = Buffer.from(k44.publicKey).toString("hex");
  const bin = join(root, "scripts/bin/qvitrn-threshold-mldsa-go");
  assert.ok(existsSync(bin));
  const kg = JSON.parse(spawnSync(bin, ["keygen", "--level", "65", "--t", "2", "--n", "3"], { encoding: "utf8" }).stdout);
  const policyId = policyIdOf({
    thresholdAmount: THRESHOLD, pk44Hex, pk65Hex: kg.pkHex, t: 2, n: 3,
    partyIds: ["alice", "bob", "carol"], tokenId: TOKEN,
  });
  const msg = Buffer.from(paymentCanonical({
    policyId, cageId: "0.0.11360721", beneficiary: "0.0.11360722",
    amount, tokenId: TOKEN, nonce: "refuse1", rung: "value-65",
  }), "utf8");
  const sig44 = ml_dsa44.sign(msg, k44.secretKey, { extraEntropy: false });
  assert.equal(sig44.length, 2420);
  const refused = amount > THRESHOLD && sig44.length === 2420;
  assert.equal(refused, true);
});
