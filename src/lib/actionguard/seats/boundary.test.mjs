// @ts-nocheck
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)));

const FORBIDDEN = {
  midnight: [
    /seats\/starknet/,
    /seats\/hedera/,
    /@hashgraph/,
    /@starknet-io/,
    /lib\/starknet/,
    /STARKNET_PRIVATE_KEY/,
    /HEDERA_OPERATOR/,
    /anchorHedera/,
    /anchorStarknet/,
  ],
  starknet: [
    /seats\/midnight/,
    /seats\/hedera/,
    /@hashgraph/,
    /preview-transfer/,
    /lib\/midnight/,
    /MIDNIGHT_SEED/,
    /HEDERA_OPERATOR/,
    /anchorMidnight/,
    /anchorHedera/,
  ],
  hedera: [
    /seats\/midnight/,
    /seats\/starknet/,
    /@starknet-io/,
    /preview-transfer/,
    /lib\/midnight/,
    /lib\/starknet/,
    /MIDNIGHT_SEED/,
    /STARKNET_PRIVATE_KEY/,
    /anchorMidnight/,
    /anchorStarknet/,
  ],
};

function walk(dir) {
  /** @type {string[]} */
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const next = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(next));
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name)) files.push(next);
  }
  return files;
}

test("a seat folder does not import another chain's signer", () => {
  const hits = [];
  for (const [seat, patterns] of Object.entries(FORBIDDEN)) {
    // The Starknet seat lives in src/seats/starknet (server and browser); see src/seats/starknet/boundary.test.mjs.
    const dir = seat === "starknet" ? path.join(root, "..", "..", "..", "seats", "starknet") : path.join(root, seat);
    assert.equal(fs.existsSync(dir), true, `missing seat folder ${seat}`);
    for (const file of walk(dir)) {
      const text = fs.readFileSync(file, "utf8");
      const imports = text.split(/\n/).filter((line) => /^\s*import\s/.test(line) || /from\s+["']/.test(line) || /import\(/.test(line));
      for (const line of imports) {
        for (const pattern of patterns) {
          if (pattern.test(line)) hits.push(`${seat}:${path.relative(root, file)}: ${line.trim()}`);
        }
      }
    }
  }
  assert.deepEqual(hits, []);
});
