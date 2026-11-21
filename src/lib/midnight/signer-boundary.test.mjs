// @ts-nocheck
/**
 * Who can reach the Midnight signer. Scans all of src/ (pages, components, libraries and every
 * API route) and scripts/. Only the Midnight seat may import or name the desk signer, its seed,
 * its PQ keys or its gate:
 *   src/lib/midnight/**, src/seats/midnight/**, src/routes/midnight.*.tsx,
 *   src/routes/action-guard.desk.midnight.tsx, src/routes/api/rail.midnight*.ts,
 *   src/routes/api/midnight-status.ts, src/routes/api/membership.ts,
 *   and the Midnight seal function (scripts/midnight-seal-entry.mjs, scripts/midnight-fn-db.mjs).
 * The shared /api/rail, the bridge and the other seats cannot reach it except over HTTP
 * through /api/rail/midnight, which runs the desk gate.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, "../..");
const repo = path.resolve(src, "..");
const API = path.join(src, "routes/api");

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const next = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(next));
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name) && !/\.test\./.test(entry.name) && entry.name !== "routeTree.gen.ts") out.push(next);
  }
  return out;
}
const importLines = (file) =>
  fs.readFileSync(file, "utf8").split(/\n/).filter((line) => /^\s*import\s/.test(line) || /from\s+["']/.test(line) || /import\(/.test(line) || /require\(/.test(line));
const rel = (file) => path.relative(repo, file);

const MIDNIGHT_API = /^(rail\.midnight(\.[a-z]+)?\.ts|midnight-status\.ts|membership\.ts)$/;
const MIDNIGHT_FUNCTION = ["scripts/midnight-seal-entry.mjs", "scripts/midnight-fn-db.mjs"].map((f) => path.join(repo, f));
const MIDNIGHT = new Set([
  ...walk(path.join(src, "lib/midnight")),
  ...walk(path.join(src, "seats/midnight")),
  ...fs.readdirSync(path.join(src, "routes")).filter((f) => /^(midnight\..+|action-guard\.desk\.midnight)\.tsx$/.test(f)).map((f) => path.join(src, "routes", f)),
  ...fs.readdirSync(API).filter((f) => MIDNIGHT_API.test(f)).map((f) => path.join(API, f)),
  ...MIDNIGHT_FUNCTION,
]);
const OUTSIDE = [...walk(src), ...walk(path.join(repo, "scripts"))].filter((f) => !MIDNIGHT.has(f));

/** The signer, the seed, the PQ keys and the gate. */
const SIGNER_IMPORT = /midnight\/(preview-transfer|desk-(keys|http|deps|config|session|limit|statement))|midnight-seal-entry|midnight-fn-db|@midnightntwrk\/wallet-sdk/;
const SIGNER_TEXT = /previewDeploySeal|previewSelfTransfer|MIDNIGHT_SEED_HEX|MIDNIGHT_DESK_PQ_SEED_HEX|MIDNIGHT_SESSION_KEY|handleMidnightAnchor|signMidnightStatement|midnightDeskKeys/;

test("nothing outside the Midnight seat imports or names the Midnight signer, seed, keys or gate", () => {
  assert.ok(OUTSIDE.length > 100);
  assert.ok(OUTSIDE.includes(path.join(API, "rail.ts")), "the shared rail is scanned");
  assert.ok(OUTSIDE.some((f) => /pq-bridge/.test(f)), "the bridge is scanned");
  const hits = [];
  for (const file of OUTSIDE) {
    for (const line of importLines(file)) if (SIGNER_IMPORT.test(line)) hits.push(`${rel(file)}: ${line.trim()}`);
    const named = fs.readFileSync(file, "utf8").match(SIGNER_TEXT);
    if (named) hits.push(`${rel(file)}: names ${named[0]}`);
  }
  assert.deepEqual(hits, []);
});

test("every API route other than Midnight's own is free of Midnight server code", () => {
  const routes = fs.readdirSync(API).filter((f) => !MIDNIGHT_API.test(f)).map((f) => path.join(API, f));
  assert.ok(routes.length > 10);
  const hits = [];
  for (const file of routes) for (const line of importLines(file)) if (/lib\/midnight|seats\/midnight|@midnightntwrk/.test(line)) hits.push(`${rel(file)}: ${line.trim()}`);
  assert.deepEqual(hits, []);
});

test("both ways in to the signer run the desk gate", () => {
  const route = fs.readFileSync(path.join(API, "rail.midnight.ts"), "utf8");
  assert.match(route, /handleMidnightAnchor/);
  const fn = fs.readFileSync(path.join(repo, "scripts/midnight-seal-entry.mjs"), "utf8");
  assert.match(fn, /return handleMidnightAnchor\(request, \{[^}]*submit[^}]*\}\)/, "the seal function hands every POST to the desk gate");
  assert.doesNotMatch(fn, /ACTION_GUARD_COOKIE_KEY|ag_rail_midnight/, "no shared-guard cookie in the seal function");
  const http = fs.readFileSync(path.join(here, "desk-http.mjs"), "utf8");
  assert.match(http, /openMidnightSession\(midnightSessionKey\(env\)/, "live writes need the signed Midnight session");
});

test("only previewDeploySeal leaves preview-transfer, and no funded fallback address", () => {
  const transfer = fs.readFileSync(path.join(here, "preview-transfer.server.ts"), "utf8");
  assert.doesNotMatch(transfer, /FUNDED/);
  assert.doesNotMatch(transfer, /["']mn_addr_preview1[0-9a-z]{20,}["']/);
  const writers = (transfer.match(/^export (async )?function \w+/gm) || []).filter((l) => !/indexerBlock|previewDeploySeal/.test(l));
  assert.deepEqual(writers, []);
});
