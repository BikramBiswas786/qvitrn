import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(root, "scripts/bin/qvitrn-jobbatch-stark");
const fixture = join(root, "native/jobbatch-stark/fixtures/demo-receipt.bin");

function fold(leaves) {
  let layer = leaves.map((h) => Buffer.from(h, "hex"));
  while (layer.length > 1) {
    const next = [];
    for (let i = 0; i < layer.length; i += 2) {
      const left = layer[i];
      const right = i + 1 < layer.length ? layer[i + 1] : left;
      next.push(createHash("sha256").update(left).update(right).digest());
    }
    layer = next;
  }
  return layer[0].toString("hex");
}

test("sha256 merkle fold is deterministic", () => {
  const leaves = ["11".repeat(32), "22".repeat(32), "33".repeat(32), "44".repeat(32)];
  assert.equal(fold(leaves), fold(leaves));
  assert.match(fold(leaves), /^[0-9a-f]{64}$/);
});

test("offline STARK verify fixture when CLI present", () => {
  if (!existsSync(bin) || !existsSync(fixture)) {
    // Binary gitignored on CI/Vercel — skip rather than fail.
    return;
  }
  const run = spawnSync(bin, ["verify", fixture], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const out = JSON.parse(run.stdout);
  assert.equal(out.ok, true);
  assert.equal(out.pqSound, true);
  assert.equal(out.rootHex, "136d65294d38b7e52c5368f4dc3f11054f60fe79697d6c08f6f2a40fd06fc66c");
});
