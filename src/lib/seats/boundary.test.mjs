// @ts-nocheck
/**
 * App-wide seat boundary. Each seat's pages, components, endpoints and libraries
 * may import shared pure code, but never another chain's signer, client, env or pages.
 * The Hedera public site must not import the Person 1 or Person 2 seats.
 * Only src/seats/shell-switch.tsx (used by __root.tsx) knows all three.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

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
const routes = (re) => fs.readdirSync(path.join(src, "routes")).filter((f) => re.test(f)).map((f) => path.join(src, "routes", f));
const api = (names) => names.map((n) => path.join(src, "routes/api", n)).filter((f) => fs.existsSync(f));

const SIGNERS = {
  midnight: [/lib\/midnight/, /preview-transfer/, /@midnightntwrk/, /@midnight-ntwrk/, /seats\/midnight/, /actionguard\/seats\/midnight/, /submitMidnightAnchor/, /anchorMidnight/, /MIDNIGHT_SEED/],
  starknet: [/lib\/starknet/, /@starknet-io/, /from ["']starknet["']/, /seats\/starknet/, /actionguard\/seats\/starknet/, /submitStarknetAnchor/, /anchorStarknet/, /STARKNET_PRIVATE_KEY/],
  hedera: [/@hashgraph/, /@hiero-ledger/, /seats\/hedera/, /actionguard\/seats\/hedera/, /submitHederaAnchor/, /anchorHedera/, /HEDERA_OPERATOR/, /lib\/qvitrn\/[\w-]+\.server/, /components\/qvitrn\/quick-run/, /components\/qvitrn\/shell/],
};
const ANY_SEAT = [/submitSeatAnchor/, /lib\/rail\/client/, /seats\/shell-switch/, /qvitrn-rail-seat/];

const GROUPS = {
  midnight: {
    files: [
      ...walk(path.join(src, "seats/midnight")),
      ...routes(/^midnight\..+\.tsx$/),
      ...routes(/^action-guard\.desk\.midnight\.tsx$/),
      ...walk(path.join(src, "lib/midnight")),
      ...walk(path.join(src, "lib/actionguard/seats/midnight")),
      ...api(["rail.midnight.ts", "rail.midnight.session.ts", "rail.midnight.verify.ts", "midnight-status.ts", "membership.ts"]),
    ],
    forbidden: [...SIGNERS.starknet, ...SIGNERS.hedera, ...ANY_SEAT],
  },
  starknet: {
    files: [
      ...walk(path.join(src, "seats/starknet")),
      ...routes(/^starknet\..+\.tsx$/),
      ...routes(/^action-guard\.desk\.starknet\.tsx$/),
      ...walk(path.join(src, "lib/starknet")),
      ...walk(path.join(src, "lib/actionguard/seats/starknet")),
      ...api(["rail.starknet.ts"]),
    ],
    forbidden: [...SIGNERS.midnight, ...SIGNERS.hedera, ...ANY_SEAT],
  },
  hedera: {
    files: [
      ...walk(path.join(src, "seats/hedera")),
      ...walk(path.join(src, "lib/actionguard/seats/hedera")),
      ...api(["rail.hedera.ts"]),
      // The public site: every page route that is not a Person 1 / Person 2 page, and the shared components.
      ...routes(/\.tsx$/).filter((f) => !/[/\\](midnight|starknet)\.[^/\\]+$/.test(f) && !/action-guard\.desk\.(midnight|starknet)\.tsx$/.test(f) && !/__root\.tsx$/.test(f)),
      ...walk(path.join(src, "components")),
    ],
    forbidden: [...SIGNERS.midnight, ...SIGNERS.starknet, ...ANY_SEAT],
  },
};

function importLines(text) {
  return text.split(/\n/).filter((line) => /^\s*import\s/.test(line) || /from\s+["']/.test(line) || /import\(/.test(line));
}

for (const [seat, group] of Object.entries(GROUPS)) {
  test(`${seat}: nothing in this seat imports another chain`, () => {
    assert.ok(group.files.length > 0, `no files found for ${seat}`);
    const hits = [];
    for (const file of group.files) {
      for (const line of importLines(fs.readFileSync(file, "utf8"))) {
        for (const pattern of group.forbidden) if (pattern.test(line)) hits.push(`${path.relative(src, file)}: ${line.trim()} (${pattern})`);
      }
    }
    assert.deepEqual(hits, []);
  });
}

test("the generic /api/rail route imports no chain signer", () => {
  const text = fs.readFileSync(path.join(src, "routes/api/rail.ts"), "utf8");
  const bad = importLines(text).filter((line) => [...SIGNERS.midnight, ...SIGNERS.starknet, ...SIGNERS.hedera].some((re) => re.test(line)) || /\/(midnight|starknet|hedera)\/(anchor|http)\.server/.test(line));
  assert.deepEqual(bad, []);
});

test("only the shell switch knows all three seats", () => {
  const users = [...walk(path.join(src, "routes")), ...walk(path.join(src, "components")), ...walk(path.join(src, "lib"))]
    .filter((f) => /seats\/shell-switch/.test(fs.readFileSync(f, "utf8")))
    .map((f) => path.relative(src, f));
  assert.deepEqual(users, ["routes/__root.tsx"]);
});

test("no client code reads or writes a seat in storage", () => {
  const hits = [...walk(path.join(src, "seats")), ...walk(path.join(src, "components")), ...walk(path.join(src, "routes"))]
    .filter((f) => /qvitrn-rail-seat|qvitrn\.seat|readSeat\(|writeSeat\(/.test(fs.readFileSync(f, "utf8")))
    .map((f) => path.relative(src, f));
  assert.deepEqual(hits, []);
});

/** The shared rail machinery that Starknet and Hedera use. Midnight writes never pass through it. */
const SHARED_RAIL = [
  ...api(["rail.ts", "rail.session.ts"]),
  path.join(src, "lib/actionguard/seats/session-client.ts"),
  path.join(src, "lib/actionguard/seats/guard.server.ts"),
  path.join(src, "lib/actionguard/seats/limit.server.ts"),
  path.join(src, "lib/actionguard/seats/storage.mjs"),
  path.join(src, "lib/qvitrn/pq-bridge.ts"),
  path.join(src, "components/qvitrn/pq-bridge-form.tsx"),
].filter((f) => fs.existsSync(f));

test("the shared rail imports nothing from Midnight and names no Midnight writer", () => {
  assert.ok(SHARED_RAIL.length >= 6);
  const hits = [];
  for (const file of SHARED_RAIL) {
    const text = fs.readFileSync(file, "utf8");
    for (const line of importLines(text)) if (SIGNERS.midnight.some((re) => re.test(line))) hits.push(`${path.relative(src, file)}: ${line.trim()}`);
    if (/submitMidnightAnchor|previewDeploySeal|previewSelfTransfer|MIDNIGHT_SEED|MIDNIGHT_SESSION_KEY|MIDNIGHT_DESK_PQ|mn_desk_session/.test(text)) hits.push(`${path.relative(src, file)}: names a Midnight writer or secret`);
  }
  assert.deepEqual(hits, []);
});

test("Midnight imports none of the shared rail write machinery", () => {
  const hits = [];
  for (const file of GROUPS.midnight.files) {
    for (const line of importLines(fs.readFileSync(file, "utf8"))) {
      if (/seats\/(session-client|guard\.server|guard\.mjs|limit\.server)|lib\/qvitrn\/pq-bridge|routes\/api\/rail["'.]/.test(line)) hits.push(`${path.relative(src, file)}: ${line.trim()}`);
    }
  }
  assert.deepEqual(hits, []);
});

test("the shared rail refuses Midnight: the intent check and the shared session", () => {
  const rail = fs.readFileSync(path.join(src, "routes/api/rail.ts"), "utf8");
  const at = rail.indexOf('intent.source === "midnight" || intent.dest === "midnight"');
  assert.ok(at > 0 && at < rail.indexOf("canonicalIntent(intent)"), "Midnight is refused before the intent is checked");
  const session = fs.readFileSync(path.join(src, "routes/api/rail.session.ts"), "utf8");
  assert.match(session, /chain === "midnight"\) return railJson\([^)]*\}, 410\)/);
  assert.equal(fs.existsSync(path.join(src, "lib/actionguard/seats/midnight")), false, "no Midnight writer in the shared seat code");
});
