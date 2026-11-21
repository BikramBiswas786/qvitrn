// @ts-nocheck
/**
 * Two-way import boundary for the Starknet seat, across src/ including the API routes.
 *  - src/seats/starknet imports only its own files and an allowlist of packages.
 *  - The Starknet signer and key name appear only inside src/seats/starknet.
 *  - Midnight and Hedera code (seat folders, signers, rail routes, the bridge) never import the Starknet seat.
 *  - No file imports both the Starknet seat and a Midnight or Hedera signer.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, "..", "..");
const seatDir = here;

function walk(dir) {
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
const inSeat = (file) => file.startsWith(seatDir + path.sep);

const STARKNET_IMPORT = /(^|\/)seats\/starknet(\/|$)/;
const STARKNET_SDK = /^(starknet|@scure\/starknet|@starknet-io\/.*)$/;
const MIDNIGHT_SIGNER = [/actionguard\/seats\/midnight/, /lib\/midnight\//, /preview-transfer/, /@midnight-ntwrk\//, /midnight-wallet/];
const HEDERA_SIGNER = [/actionguard\/seats\/hedera/, /onboard\.server/, /@hiero-ledger\//, /@hashgraph\//];
const OTHER_SIGNERS = [...MIDNIGHT_SIGNER, ...HEDERA_SIGNER];

/** Midnight and Hedera code paths that must never reach the Starknet seat. */
const OTHER_CHAIN_FILE = (r) =>
  /(^|\/)(midnight|hedera)[^/]*\//i.test(r) ||
  /midnight|hedera/i.test(path.basename(r)) ||
  (/^routes\/api\/rail(\.|$)/.test(r) && !/^routes\/api\/rail\.starknet(\.|$)/.test(r)) ||
  r === "lib/qvitrn/pq-bridge.ts" ||
  r === "components/qvitrn/pq-bridge-form.tsx" ||
  r === "lib/actionguard/http.mjs" ||
  r.startsWith("lib/actionguard/seats/");

/** The chain and key core of the seat: signer, endpoint handlers, session, quota, browser signing client. */
const CORE = (file) => {
  const r = path.relative(seatDir, file).split(path.sep).join("/");
  return !r.includes("/") && (/\.mjs$/.test(r) || /\.server\.ts$/.test(r) || ["client.ts", "rail.ts", "seal.ts", "copy.ts", "session-box.tsx", "rail-anchor.tsx"].includes(r));
};

test("the Starknet chain core imports only its own files and allowed packages", () => {
  const allowed = [/^\.\//, /^starknet$/, /^@noble\/hashes\//, /^@noble\/post-quantum\//, /^react$/, /^\.\/[\w.-]+$/, /^node:(crypto|assert\/strict|fs|path|test|url)$/, /^@\/lib\/db$/];
  const hits = [];
  const core = all.filter((f) => inSeat(f) && CORE(f) && !/\.test\./.test(f));
  assert.ok(core.length >= 10, "core files found");
  for (const file of core) {
    for (const spec of importsOf(fs.readFileSync(file, "utf8"))) {
      if (!allowed.some((re) => re.test(spec))) hits.push(`${rel(file)} imports ${spec}`);
    }
  }
  assert.deepEqual(hits, []);
});

test("the Starknet key and SDK live only in src/seats/starknet", () => {
  const hits = [];
  for (const file of all.filter((f) => !inSeat(f) && !/\.test\.(m?js|ts)$/.test(f))) {
    const text = fs.readFileSync(file, "utf8");
    if (/STARKNET_PRIVATE_KEY/.test(text)) hits.push(`${rel(file)} names STARKNET_PRIVATE_KEY`);
    for (const spec of importsOf(text)) if (STARKNET_SDK.test(spec)) hits.push(`${rel(file)} imports ${spec}`);
  }
  assert.deepEqual(hits, []);
});

test("Midnight and Hedera code, including the API routes and the bridge, never import the Starknet seat", () => {
  const hits = [];
  for (const file of all.filter((f) => !inSeat(f))) {
    const r = rel(file);
    if (!OTHER_CHAIN_FILE(r)) continue;
    for (const spec of importsOf(fs.readFileSync(file, "utf8"))) if (STARKNET_IMPORT.test(spec)) hits.push(`${r} imports ${spec}`);
  }
  assert.deepEqual(hits, []);
});

test("no file outside the seat imports both the Starknet seat and a Midnight or Hedera signer or wallet", () => {
  const hits = [];
  for (const file of all.filter((f) => !inSeat(f))) {
    const r = rel(file);
    const specs = importsOf(fs.readFileSync(file, "utf8"));
    const starknet = specs.some((s) => STARKNET_IMPORT.test(s));
    const other = specs.filter((s) => OTHER_SIGNERS.some((re) => re.test(s)) || /seats\/(midnight|hedera)\//.test(s));
    if (starknet && other.length && r !== "seats/shell-switch.tsx") hits.push(`${r} imports the Starknet seat and ${other.join(", ")}`);
  }
  assert.deepEqual(hits, []);
});

test("the legacy /api/rail and the bridge do not load the Starknet signer", () => {
  for (const r of ["routes/api/rail.ts", "routes/api/rail.session.ts", "lib/qvitrn/pq-bridge.ts", "lib/actionguard/seats/session-client.ts", "lib/actionguard/seats/guard.server.ts"]) {
    const text = fs.readFileSync(path.join(src, r), "utf8");
    assert.equal(/anchorStarknet|handleStarknetRail|submitStarknetAnchor|seats\/starknet|from\s+["']starknet["']|STARKNET_/.test(text), false, r);
  }
  assert.equal(fs.existsSync(path.join(src, "lib/actionguard/seats/starknet")), false, "no Starknet writer in the shared seat code");
  for (const r of ["routes/api/rail.starknet.ts", "routes/api/rail.starknet.session.ts"]) {
    const specs = importsOf(fs.readFileSync(path.join(src, r), "utf8"));
    assert.ok(specs.includes("@/seats/starknet/http.server"), `${r} uses the Starknet seat handler`);
    assert.equal(specs.some((s) => /actionguard\/seats\/(guard|limit|session-client|cookies)|lib\/midnight|seats\/(midnight|hedera)/.test(s)), false, `${r} uses no shared rail gate`);
  }
});

test("the Starknet seat imports none of the shared rail write machinery", () => {
  const hits = [];
  for (const file of all.filter(inSeat)) {
    for (const spec of importsOf(fs.readFileSync(file, "utf8"))) {
      if (/actionguard\/seats\/(session-client|guard\.server|guard\.mjs|limit\.server|cookies|storage)|lib\/qvitrn\/pq-bridge/.test(spec)) hits.push(`${rel(file)} imports ${spec}`);
    }
  }
  assert.deepEqual(hits, []);
});
