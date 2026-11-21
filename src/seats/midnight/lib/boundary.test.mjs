// @ts-nocheck
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, "../../..");

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const next = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(next));
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name) && !/\.test\./.test(entry.name)) out.push(next);
  }
  return out;
}

function importLines(file) {
  return fs.readFileSync(file, "utf8").split(/\n/).filter((line) => /^\s*import\s/.test(line) || /from\s+["']/.test(line) || /import\(/.test(line) || /require\(/.test(line));
}

/** The Midnight tree. */
const MIDNIGHT = [
  ...walk(path.join(src, "seats/midnight")),
  ...fs.readdirSync(path.join(src, "routes/api")).filter((name) => /^(rail\.midnight(\.|$)|midnight-status\.ts$)/.test(name)).map((name) => path.join(src, "routes/api", name)),
];

/** Starknet, Hedera, and the shared rail and seat code they use. */
const OTHERS = [
  ...walk(path.join(src, "lib/actionguard/seats")),
  ...walk(path.join(src, "seats/starknet")),
  ...walk(path.join(src, "seats/hedera")),
  ...walk(path.join(src, "lib/rail")),
  ...walk(path.join(src, "lib/qvitrn")),
  ...walk(path.join(src, "lib/starknet")),
  ...fs.readdirSync(path.join(src, "routes/api")).filter((name) => /^rail(\.|$)/.test(name) && !/^rail\.midnight/.test(name)).map((name) => path.join(src, "routes/api", name)),
  path.join(src, "lib/actionguard/http.mjs"),
  path.join(src, "components/qvitrn/pq-bridge-form.tsx"),
];

// Shared pure code (seat ids, desk notices, seat routing) is allowed. Chain code and the shared rail are not.
const MIDNIGHT_MUST_NOT_IMPORT = [/seats\/(starknet|hedera)/, /session-client/, /guard\.server/, /limit\.server/, /lib\/rail/, /lib\/qvitrn/, /lib\/starknet/, /@hashgraph/, /@hiero-ledger/, /["']starknet["']/, /@starknet-io/, /@scure\/starknet/, /hedera/i, /starknet/i];
const OTHERS_MUST_NOT_IMPORT = [/lib\/midnight/, /rail\.midnight/, /seats\/midnight/, /preview-transfer/, /@midnightntwrk/, /@midnight-ntwrk/];

test("the Midnight tree imports nothing from Starknet, Hedera, or the shared rail", () => {
  assert.ok(MIDNIGHT.length > 10);
  const hits = [];
  for (const file of MIDNIGHT) {
    for (const line of importLines(file)) {
      if (MIDNIGHT_MUST_NOT_IMPORT.some((re) => re.test(line))) hits.push(`${path.relative(src, file)}: ${line.trim()}`);
    }
  }
  assert.deepEqual(hits, []);
});

test("Starknet, Hedera, and the shared rail import nothing from the Midnight tree", () => {
  const hits = [];
  for (const file of OTHERS) {
    for (const line of importLines(file)) {
      if (OTHERS_MUST_NOT_IMPORT.some((re) => re.test(line))) hits.push(`${path.relative(src, file)}: ${line.trim()}`);
    }
    if (/MIDNIGHT_SEED|MIDNIGHT_SESSION_KEY|MIDNIGHT_DESK_PQ/.test(fs.readFileSync(file, "utf8"))) hits.push(`${path.relative(src, file)}: reads a Midnight secret`);
  }
  assert.deepEqual(hits, []);
});

test("the Midnight tree reads only Midnight secrets and never another chain's key", () => {
  const bad = [];
  for (const file of MIDNIGHT) {
    const text = fs.readFileSync(file, "utf8");
    for (const match of text.matchAll(/process\.env\.([A-Z0-9_]+)/g)) {
      if (!/^(MIDNIGHT_[A-Z0-9_]+|DATABASE_URL|VERCEL_ENV|NODE_ENV)$/.test(match[1])) bad.push(`${path.relative(src, file)}: ${match[1]}`);
    }
    if (/STARKNET_PRIVATE_KEY|HEDERA_OPERATOR/.test(text)) bad.push(`${path.relative(src, file)}: names another rail's secret`);
  }
  assert.deepEqual(bad, []);
});

test("Midnight has its own rail routes, cookie, and tables", () => {
  for (const name of ["rail.midnight.ts", "rail.midnight.session.ts", "rail.midnight.verify.ts"]) {
    const text = fs.readFileSync(path.join(src, "routes/api", name), "utf8");
    assert.match(text, /@\/seats\/midnight\/lib\/desk-http\.mjs/, name);
    assert.doesNotMatch(text, /actionguard\/seats/, name);
  }
  assert.equal(fs.existsSync(path.join(src, "routes/api/midnight")), false, "no separate /api/midnight tree");
  assert.equal(fs.existsSync(path.join(src, "lib/midnight")), false, "Midnight code lives only in src/seats/midnight");
  const session = fs.readFileSync(path.join(here, "desk-session.mjs"), "utf8");
  assert.match(session, /mn_desk_session/);
  assert.match(session, /"\/api\/rail\/midnight"/);
  const sql = fs.readFileSync(path.join(src, "../migrations/0006_midnight_desk.sql"), "utf8");
  assert.match(sql, /midnight_write_quota/);
  assert.match(sql, /midnight_write_nonce/);
  const transfer = fs.readFileSync(path.join(here, "preview-transfer.server.ts"), "utf8");
  assert.doesNotMatch(transfer, /mn_addr_preview1/, "no hard-coded funded address");
  assert.match(transfer, /export async function previewDeploySeal\(payload: string\)/);
  assert.equal((transfer.match(/^export async function \w+/gm) || []).filter((line) => !/indexerBlock|previewDeploySeal/.test(line)).length, 0, "the only writer export takes the checked payload");
  assert.doesNotMatch(transfer, /parseClientCursor/, "no browser fee cursor");
  assert.match(transfer, /networkId: "preview"/);
  const client = fs.readFileSync(path.join(here, "desk-client.ts"), "utf8");
  assert.doesNotMatch(client, /submitAnchorFromWallet|sessionStorage|localStorage/, "no wallet fallback and no fee cursor in the browser");
});
