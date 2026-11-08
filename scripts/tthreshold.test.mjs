import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(root, "scripts/bin/qvitrn-threshold-mldsa");

function sha384Text(value) {
  return createHash("sha384").update(value, "utf8").digest("hex");
}

test("threshold ML-DSA-44 2-of-3 verifies with noble ml_dsa44", async (t) => {
  if (!existsSync(bin)) {
    t.skip("CLI binary missing — build native/threshold-mldsa-cli");
    return;
  }
  const kg = JSON.parse(
    spawnSync(bin, ["keygen", "--t", "2", "--n", "3"], { encoding: "utf8" }).stdout,
  );
  assert.equal(kg.scheme, "threshold-ml-dsa-44");
  assert.equal(kg.pkHex.length, 1312 * 2);

  const partyIds = ["alice", "bob", "carol"];
  const policyLines = [
    "q-vitrn/tthreshold-policy@1",
    "scheme=threshold-ml-dsa-44",
    "t=2",
    "n=3",
    `pkHex=${kg.pkHex}`,
    "tokenId=0.0.11345194",
    ...[...partyIds].sort().map((id) => `party=${id}`),
  ];
  const policyId = sha384Text(policyLines.join("\n"));
  const releaseLines = [
    "q-vitrn/tthreshold@1",
    policyId,
    "0.0.11360799",
    "0.0.11360721",
    "1",
    "0.0.11345194",
    "unittest1",
  ];
  const messageHex = Buffer.from(releaseLines.join("\n"), "utf8").toString("hex");
  const signReq = JSON.stringify({
    pkHex: kg.pkHex,
    shareHex: kg.shareHex,
    active: [0, 2],
    messageHex,
    maxRetries: 64,
  });
  const sign = JSON.parse(
    spawnSync(bin, ["sign-json"], { input: signReq, encoding: "utf8" }).stdout,
  );
  assert.equal(sign.signatureHex.length, 2420 * 2);
  const ok = ml_dsa44.verify(
    Uint8Array.from(Buffer.from(sign.signatureHex, "hex")),
    Uint8Array.from(Buffer.from(messageHex, "hex")),
    Uint8Array.from(Buffer.from(kg.pkHex, "hex")),
  );
  assert.equal(ok, true);

  const rootHash = sha384Text(
    sign.roundTranscripts.round1Hash + sign.roundTranscripts.round2Hash + sign.roundTranscripts.round3Hash,
  );
  assert.equal(rootHash, sign.roundTranscripts.roundsRoot);
});

test("tescrow honesty still describes multi-sig not threshold", async () => {
  const { readFileSync } = await import("node:fs");
  const doc = readFileSync(join(root, "docs/qvitrn/THRESHOLD-ESCROW.md"), "utf8");
  assert.match(doc, /multi-signature aggregation/i);
  assert.match(doc, /\/tthreshold/);
});
