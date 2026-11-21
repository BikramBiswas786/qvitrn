// @ts-nocheck
/**
 * Two-way import boundary for the Hedera seat (Person 3), across src/ including the API routes.
 *  - The Hedera seat (src/lib/actionguard/seats/hedera, src/seats/hedera, its routes) imports no Midnight or Starknet code.
 *  - Midnight and Starknet code, including their routes, never imports the Hedera seat or a Hedera SDK.
 *  - The shared /api/rail, its session, the bridge and the shared rail client cannot reach the Hedera signer.
 *  - Only the Hedera seat's own endpoints reach the seat signer.
 * Reads files only. No network, no chain.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, "..", "..", "..");
const seatServer = path.join(src, "lib/actionguard/seats/hedera");
const seatPages = path.join(src, "seats/hedera");

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const next = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(next));
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name) && !entry.name.endsWith(".gen.ts")) out.push(next);
  }
  return out;
}

function importsOf(text) {
  const specs = [];
  const re = /(?:import\s[^'"]*?from\s*|import\s*\(\s*|import\s+|export\s[^'"]*?from\s*)["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(text))) specs.push(m[1]);
  return specs;
}

const rel = (file) => path.relative(src, file).split(path.sep).join("/");
const all = walk(src);
const code = all.filter((f) => !/\.test\.(m?js|ts)$/.test(f));
const read = (r) => fs.readFileSync(path.join(src, r), "utf8");
const api = (re) => fs.readdirSync(path.join(src, "routes/api")).filter((n) => re.test(n)).map((n) => `routes/api/${n}`);

const HEDERA_ROUTES = ["routes/api/rail.hedera.ts", "routes/api/rail.hedera.session.ts", "routes/api/action-guard.hedera.ts", "routes/action-guard.desk.hedera.tsx"];
const HEDERA_FILES = [...walk(seatServer), ...walk(seatPages)].filter((f) => !/\.test\./.test(f)).map(rel).concat(HEDERA_ROUTES);

const MIDNIGHT = [/(^|\/)seats\/midnight(\/|$)/, /actionguard\/seats\/midnight/, /lib\/midnight(\/|$)/, /preview-transfer/, /@midnight-ntwrk\//, /@midnightntwrk\//, /midnight-wallet/];
const STARKNET = [/(^|\/)seats\/starknet(\/|$)/, /actionguard\/seats\/starknet/, /lib\/starknet(\/|$)/, /^starknet$/, /@starknet-io\//, /@scure\/starknet/];
const HEDERA_SEAT = [/(^|\/)seats\/hedera(\/|$)/, /actionguard\/seats\/hedera(\/|$)/, /^\.\/hedera\//, /^\.\.\/hedera\//];
const HEDERA_SIGNERS = [...HEDERA_SEAT, /@hiero-ledger\//, /@hashgraph\//, /operator-signer/, /onboard\.server/];

/** Midnight and Starknet code, including their pages and API routes. */
const OTHER_SEAT_FILES = [
  ...walk(path.join(src, "seats/midnight")),
  ...walk(path.join(src, "seats/starknet")),
  ...walk(path.join(src, "lib/midnight")),
  ...walk(path.join(src, "lib/starknet")),
  ...walk(path.join(src, "lib/actionguard/seats/midnight")),
  ...walk(path.join(src, "lib/actionguard/seats/starknet")),
].map(rel)
  .concat(fs.readdirSync(path.join(src, "routes")).filter((n) => /^(midnight|starknet)\..+\.tsx$|^action-guard\.desk\.(midnight|starknet)\.tsx$/.test(n)).map((n) => `routes/${n}`))
  .concat(api(/^(rail\.(midnight|starknet)(\.|$)|starknet\.|midnight-status\.ts$|membership\.ts$)/))
  .filter((r) => !/\.test\./.test(r) && fs.existsSync(path.join(src, r)));

/** The shared rail and the bridge. */
const SHARED_RAIL = [
  "routes/api/rail.ts",
  "routes/api/rail.session.ts",
  "routes/bridge.tsx",
  "lib/qvitrn/pq-bridge.ts",
  "components/qvitrn/pq-bridge-form.tsx",
  "lib/actionguard/seats/session-client.ts",
  "lib/actionguard/seats/guard.server.ts",
  "lib/actionguard/seats/guard.mjs",
  "lib/actionguard/seats/limit.server.ts",
  "lib/actionguard/seats/storage.mjs",
  "lib/actionguard/seats/cookies.mjs",
  "lib/actionguard/seats/ids.mjs",
].filter((r) => fs.existsSync(path.join(src, r)));

test("the Hedera seat, its pages and its API routes import no Midnight or Starknet code", () => {
  assert.ok(HEDERA_FILES.length >= 14, `found ${HEDERA_FILES.length} Hedera files`);
  const hits = [];
  for (const r of HEDERA_FILES) {
    for (const spec of importsOf(read(r))) if ([...MIDNIGHT, ...STARKNET].some((re) => re.test(spec))) hits.push(`${r} imports ${spec}`);
    if (/MIDNIGHT_SEED|STARKNET_PRIVATE_KEY|anchorMidnight|anchorStarknet/.test(read(r))) hits.push(`${r} names another chain's signer`);
  }
  assert.deepEqual(hits, []);
});

test("Midnight and Starknet code, including their API routes, never imports the Hedera seat or a Hedera SDK", () => {
  assert.ok(OTHER_SEAT_FILES.length >= 10, `found ${OTHER_SEAT_FILES.length} other-seat files`);
  const hits = [];
  for (const r of OTHER_SEAT_FILES) {
    for (const spec of importsOf(read(r))) if (HEDERA_SIGNERS.some((re) => re.test(spec))) hits.push(`${r} imports ${spec}`);
  }
  assert.deepEqual(hits, []);
});

test("the shared /api/rail, its session, the bridge and the shared rail client cannot reach the Hedera signer", () => {
  assert.ok(SHARED_RAIL.length >= 8);
  const hits = [];
  for (const r of SHARED_RAIL) {
    const text = read(r);
    for (const spec of importsOf(text)) if (HEDERA_SIGNERS.some((re) => re.test(spec)) || /\/qvitrn\/[\w-]+\.server/.test(spec)) hits.push(`${r} imports ${spec}`);
    if (/HEDERA_OPERATOR_KEY|anchorHedera|submitSeatTopicMessage|handleHederaRail|handleHederaActionGuard/.test(text)) hits.push(`${r} names the Hedera signer or endpoint handler`);
  }
  assert.deepEqual(hits, []);
});

test("only the Hedera seat endpoints reach the seat signer", () => {
  /** Resolve an import to a src-relative path without extension. */
  const target = (file, spec) => {
    if (spec.startsWith("@/")) return spec.slice(2);
    if (spec.startsWith(".")) return rel(path.resolve(path.dirname(file), spec)).replace(/\.(ts|tsx|mjs|js)$/, "");
    return spec;
  };
  const importers = (wanted) => code.filter((f) => importsOf(fs.readFileSync(f, "utf8")).some((s) => wanted.includes(target(f, s).replace(/\.(ts|tsx|mjs|js)$/, "")))).map(rel).sort();
  const seat = (name) => `lib/actionguard/seats/hedera/${name}`;
  assert.deepEqual(importers([seat("signer.server")]), [seat("action-guard.server.ts"), seat("anchor.server.ts")]);
  assert.deepEqual(importers([seat("anchor.server")]), [seat("http.server.ts")]);
  assert.deepEqual(importers([seat("http.server"), seat("action-guard.server")]), ["routes/api/action-guard.hedera.ts", "routes/api/rail.hedera.session.ts", "routes/api/rail.hedera.ts"]);
  const sdkUsers = code.filter((f) => f.startsWith(seatServer + path.sep) && importsOf(fs.readFileSync(f, "utf8")).some((s) => /@hiero-ledger\//.test(s))).map(rel);
  assert.deepEqual(sdkUsers, ["lib/actionguard/seats/hedera/signer.server.ts"]);
  assert.match(fs.readFileSync(path.join(seatServer, "signer.server.ts"), "utf8"), /forTestnet\(\)/);
});

test("the shared Action Guard module signs nothing; the Hedera route injects the seat writer", () => {
  const http = read("lib/actionguard/http.mjs");
  for (const spec of importsOf(http)) assert.equal(/onboard\.server|operator-signer|@hiero-ledger|@hashgraph|signer\.server|seats\/(midnight|starknet)/.test(spec), false, spec);
  assert.doesNotMatch(http, /anchorTopic|HEDERA_OPERATOR_KEY|consumeRailQuota/);
  assert.doesNotMatch(read("routes/api/action-guard.ts"), /seats\/hedera|hedera:/);
});

test("the Hedera seat server core imports only its own files and an allowlist", () => {
  const allowed = [/^\.\/[\w.-]+$/, /^\.\.\/\.\.\/http\.mjs$/, /^@noble\/(curves|hashes)\//, /^@hiero-ledger\/sdk$/, /^node:crypto$/, /^@\/lib\/db$/, /^@\/lib\/qvitrn\/wallet$/];
  const hits = [];
  for (const file of walk(seatServer).filter((f) => !/\.test\./.test(f))) {
    for (const spec of importsOf(fs.readFileSync(file, "utf8"))) if (!allowed.some((re) => re.test(spec))) hits.push(`${rel(file)} imports ${spec}`);
  }
  assert.deepEqual(hits, []);
});
