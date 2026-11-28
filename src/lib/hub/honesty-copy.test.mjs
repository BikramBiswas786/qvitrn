import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { PAUSED_BANNER, WRITE_RESERVE_HBAR, isWritePaused, pausedDetail } from "./paused.mjs";

const root = new URL("../../../", import.meta.url);
const read = (/** @type {string} */ path) => readFileSync(new URL(path, root), "utf8");

/** Files whose text a hub visitor sees: the four desks, the hub index, shared hub parts, the site chrome and the home page. */
function hubCopyFiles() {
  const routes = readdirSync(new URL("src/routes/", root)).filter((f) => /^hub[.].*\.tsx$/.test(f)).map((f) => `src/routes/${f}`);
  const parts = readdirSync(new URL("src/components/hub/", root)).map((f) => `src/components/hub/${f}`);
  return [...routes, ...parts, "src/components/site/site-map.ts", "src/components/qvitrn/shell.tsx", "src/components/qvitrn/seat-bar.tsx", "src/components/site/seat-frame.tsx", "src/routes/index.tsx", "src/routes/start.tsx", "src/lib/hub/write.ts"];
}

// Phrases that must not render on the hub or its chrome. Each is one the project rules or the copy deck removed.
const BANNED = [
  /post-quantum timestamp/i,
  /trusted timestamp/i,
  /qualified timestamp/i,
  /legal proof/i,
  /proves when it was created/i,
  /gap in the market/i,
  /prove i had it first/i,
  /second Datasite/i,
  /with or without this site/i,
  /even with this site offline/i,
  /provesHardware/,
  /qrng\s*=\s*false/,
  /Live on Hedera testnet/i,
  /\bStart free\b/,
  /Person [123]/,
];

test("banned phrases do not appear in hub, shell, seat or home copy", () => {
  for (const file of hubCopyFiles()) {
    const text = read(file);
    for (const pattern of BANNED) {
      const hit = text.match(pattern);
      assert.equal(hit, null, `${file} contains banned copy: "${hit?.[0]}"`);
    }
  }
});

test("'first' is not a priority claim in a hub tile or headline", () => {
  const siteMap = read("src/components/site/site-map.ts");
  const hubBlock = siteMap.slice(siteMap.indexOf("export const HUB"), siteMap.indexOf("export const START"));
  assert.doesNotMatch(hubBlock, /\bfirst\b/i);
  for (const file of hubCopyFiles().filter((f) => f.startsWith("src/routes/hub"))) {
    const text = read(file);
    for (const line of text.split("\n").filter((l) => /\b(kicker|title|lede|name|line)=|^\s*(name|line):/.test(l))) {
      assert.doesNotMatch(line, /\bfirst\b/i, `${file}: ${line.trim()}`);
    }
  }
});

test("the data-room tile and the desk 3 tile carry the agreed names", () => {
  const siteMap = read("src/components/site/site-map.ts");
  const row = (/** @type {string} */ to) => siteMap.split("\n").find((l) => l.includes(`to: "${to}"`)) ?? "";
  assert.match(row("/hub/counsel"), /name: "Record a file fingerprint"/);
  assert.match(row("/hub/room"), /Two-key release/);
  const counsel = read("src/routes/hub.counsel.tsx");
  assert.match(counsel, /kicker="Record a file fingerprint"/);
  assert.match(counsel, /title="Record a file fingerprint"/);
});

test("hub tiles say Preview, not Free, and carry the honest price line", () => {
  const siteMap = read("src/components/site/site-map.ts");
  const hubBlock = siteMap.slice(siteMap.indexOf("export const HUB"), siteMap.indexOf("export const START"));
  assert.doesNotMatch(hubBlock, /badge: "Free"|price: "Free"/);
  assert.equal((hubBlock.match(/badge: "Preview"/g) ?? []).length, 4);
  assert.equal((hubBlock.match(/price: "Your Hedera wallet pays the write\."/g) ?? []).length, 3);
  assert.equal((hubBlock.match(/price: "No account\. No wallet\. No test credit\."/g) ?? []).length, 1);
});

test("the Start link says test credit and does not appear on hub routes", () => {
  const shell = read("src/components/qvitrn/shell.tsx");
  assert.match(shell, /Set up test credit/);
  assert.match(shell, /isHub/);
  assert.match(shell, /not independently audited/);
  assert.match(shell, /path === "\/hub" \|\| path\.startsWith\("\/hub\/"\)/);
});

test("the footer and the home meta no longer claim the site is not needed", () => {
  const shell = read("src/components/qvitrn/shell.tsx");
  assert.match(shell, /This preview is not a substitute for checking the log yourself/);
  const home = read("src/routes/index.tsx");
  assert.match(home, /record a fingerprint on a public test log with an ML-DSA-65 signature/);
});

test("seat labels show the network, never Person 1, 2 or 3", () => {
  for (const file of ["src/components/qvitrn/seat-bar.tsx", "src/components/site/seat-frame.tsx"]) {
    assert.doesNotMatch(read(file), /Person [123]|seat\.name|item\.name/, file);
  }
});

test("desk 3 keeps the claim on the computer and does not put it in the job sent to the server", () => {
  const counsel = read("src/routes/hub.counsel.tsx");
  assert.match(counsel, /The claim stays in the receipt on this computer\. It is not sent to the server\. Only the file fingerprint is written to the public test log\./);
  assert.match(counsel, /aria-describedby="[^"]*\bclaim-notice\b[^"]*"/);
  assert.match(counsel, /buildJob\("file_proof", FILE_FINGERPRINT_PURPOSE, sha384\)/);
  assert.doesNotMatch(counsel, /buildJob\("file_proof", claim/);
  const room = read("src/routes/hub.room.tsx");
  assert.match(room, /buildJob\("room_release", ROOM_PURPOSE, pending\.sha384\)/);
  assert.match(room, /sealHubReceipt\(/);
  const pki = read("src/routes/hub.pki.tsx");
  assert.match(pki, /signJobForReceipt\(job, "claimant"\)/);
  assert.match(pki, /schema: HUB_SCHEMA_V2|seal\(/);
});

test("the hub wallet bar offers HashPack, MetaMask, and the desk wallet", () => {
  const bar = read("src/components/hub/wallet-bar.tsx");
  assert.match(bar, /Connect HashPack/);
  assert.match(bar, /Connect MetaMask/);
  assert.match(bar, /Desk wallet/);
  assert.match(bar, /wallet_addEthereumChain/);
});

test("the hub index names what funding buys and does not call the preview a purchase", () => {
  const index = read("src/routes/hub.index.tsx");
  assert.match(index, /data-testid="raise-scope"/);
  assert.match(index, /Funding pays for that list\. It does not change what the four desks do today\./);
  assert.match(index, /This page is not an HSM/);
  assert.match(index, /This preview is not one/);
  assert.doesNotMatch(index, /ready for investment|Series [A-C]|customers pay/i);
});

test("/hub has an index route, a Verify link, four tiles, and a not-found splat", () => {
  assert.ok(existsSync(new URL("src/routes/hub.index.tsx", root)), "src/routes/hub.index.tsx is missing");
  const index = read("src/routes/hub.index.tsx");
  assert.match(index, /createFileRoute\("\/hub\/"\)/);
  for (const to of ["/hub/pki", "/hub/room", "/hub/counsel", "/hub/evidence"]) assert.ok(index.includes(to) || /HUB/.test(index), to);
  assert.match(index, /No account\. No wallet\. No test credit\. Test network only\. A receipt is not legal evidence\./);
  assert.match(read("src/components/hub/frame.tsx"), /Verify a receipt/);
  assert.ok(existsSync(new URL("src/routes/hub.$.tsx", root)), "the not-found splat route is missing");
  assert.match(read("src/routes/hub.$.tsx"), /<h1\b[^>]*>Page not found<\/h1>/);
  const tree = read("src/routeTree.gen.ts");
  assert.match(tree, /'\/hub\/'|"\/hub\/"/);
  assert.match(read("src/components/qvitrn/shell.tsx"), /path === "\/hub"/);
});

test("writing is paused when the operator is unset or under the 5 HBAR reserve", () => {
  assert.equal(WRITE_RESERVE_HBAR, 5);
  assert.equal(isWritePaused({ operatorReady: false, balanceHbar: "100.0000" }), "paused");
  assert.equal(isWritePaused({ operatorReady: true, balanceHbar: "0.0011" }), "paused");
  assert.equal(isWritePaused({ operatorReady: true, balanceHbar: "4.9999" }), "paused");
  assert.equal(isWritePaused({ operatorReady: true, balanceHbar: "5.0000" }), "open");
  assert.equal(isWritePaused({ operatorReady: true, balanceHbar: "989.9981" }), "open");
  // An unreadable balance is not claimed to be paused.
  assert.equal(isWritePaused({ operatorReady: true, balanceHbar: null }), "unknown");
  assert.equal(PAUSED_BANNER, "Preview: writing to the public test log is paused right now. You can still check receipts.");
});

test("a reserve refusal never reads as 'operator key is not set'", () => {
  assert.equal(
    pausedDetail("Operator reserve is held. The desk will not spend the last 5 ℏ."),
    "Nothing was written. Writing to the public test log is paused. No sequence.",
  );
  assert.equal(pausedDetail("Nothing was written. No sequence."), "Nothing was written. No sequence.");
  assert.match(read("src/lib/hub/write.ts"), /pausedDetail\(/);
  assert.match(read("src/routes/ready.tsx"), /The desk will not spend the last 5 ℏ, so writing is paused\./);
  assert.doesNotMatch(read("src/routes/ready.tsx"), /Anyone could drain the operator/);
});

test("a missing hub page is noindexed, titled Page not found, and is a 404", () => {
  const splat = read("src/routes/hub.$.tsx");
  assert.match(splat, /head:\s*\(\)\s*=>/);
  assert.match(splat, /name:\s*"robots"/);
  assert.match(splat, /content:\s*"noindex"/);
  assert.match(splat, /<h1\b[^>]*>Page not found<\/h1>/);
  assert.match(splat, /throw notFound\(/);
  assert.match(splat, /notFoundComponent:/);
  const smoke = read("scripts/hub-smoke.mjs");
  assert.match(smoke, /nothing-here.*404|path === "\/hub\/nothing-here"/);
});

function assertWritePausedButton(/** @type {string} */ file) {
  const text = read(file);
  assert.match(text, /useWriteState/, file);
  assert.match(text, /disabled=\{[^}]*writeState === "paused"/, file);
  assert.match(text, /"Writing is paused"/, file);
}

test("desk 1 (PKI) disables its write button when writing is paused", () => {
  assertWritePausedButton("src/routes/hub.pki.tsx");
});

test("desk 2 (Room) disables its write button when writing is paused", () => {
  assertWritePausedButton("src/routes/hub.room.tsx");
});

test("desk 3 (fingerprint / counsel) disables its write button when writing is paused", () => {
  assertWritePausedButton("src/routes/hub.counsel.tsx");
});

test("the evidence desk has no write button and keeps the check-receipts line", () => {
  const ev = read("src/routes/hub.evidence.tsx");
  assert.doesNotMatch(ev, /Writing is paused/);
  assert.doesNotMatch(ev, /useWriteState/);
  assert.doesNotMatch(ev, /anchorJob/);
  assert.match(read("src/lib/hub/paused.mjs"), /You can still check receipts\./);
  assert.match(read("src/components/qvitrn/shell.tsx"), /WritePausedBanner/);
});

test("the Start page is testnet-only and does not name a wallet company", () => {
  const start = read("src/routes/start.tsx");
  assert.match(start, /<h1\b[^>]*>Testnet only, no real funds<\/h1>/);
  assert.doesNotMatch(start, /Free on testnet/);
  assert.doesNotMatch(start, /No MetaMask\?/);
  assert.match(start, /No wallet extension\? The built-in wallet makes a fresh testnet key/);
  assert.doesNotMatch(start, /No browser wallet\?/);
});

test("desk 3's file input has a visible File to record label", () => {
  const counsel = read("src/routes/hub.counsel.tsx");
  assert.match(counsel, /<label htmlFor="counsel-file"/);
  assert.match(counsel, /File to record/);
  assert.match(counsel, /<input[^>]*id="counsel-file"/);
});

test("the shared wallet bar on /start names no wallet vendor", () => {
  const src = read("src/components/qvitrn/quick-run.tsx");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const literals = code.match(/(["'`])(?:(?!\1)[^\n\\]|\\.)*MetaMask(?:(?!\1)[^\n\\]|\\.)*\1/g) ?? [];
  const jsxText = code.match(/>[^<>{}]*MetaMask[^<>{}]*</g) ?? [];
  assert.deepEqual([...literals, ...jsxText], [], "visible wallet copy must not name a vendor");
  assert.match(code, /"Connect a browser wallet"/);
});

test("only the extension button in the wallet bar says browser wallet", () => {
  const src = read("src/components/qvitrn/quick-run.tsx");
  const buttons = src.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
  const saying = buttons.filter((b) => /browser wallet/i.test(b.replace(/^<button\b[^>]*>/, "")));
  assert.equal(saying.length, 1, `buttons saying "browser wallet": ${saying.length}`);
  assert.match(src, />\s*Use the built-in wallet\s*</);
  assert.match(src, />\s*Create a built-in wallet\s*</);
  assert.match(src, /data-testid="wallet-browser"/);
  assert.match(src, /data-testid="wallet-browser-new"/);
});

test("paused write buttons stay reachable by keyboard and say why", () => {
  const banner = read("src/components/hub/paused.tsx");
  assert.match(banner, /id="write-paused-reason"/);
  for (const page of ["hub.counsel.tsx", "hub.pki.tsx", "hub.room.tsx"]) {
    const src = read(`src/routes/${page}`);
    const buttons = (src.match(/<button\b[\s\S]*?<\/button>/g) ?? []).filter((b) => /Writing is paused/.test(b));
    assert.equal(buttons.length, 1, `${page}: one write button`);
    const b = buttons[0];
    assert.doesNotMatch(b, /(?<![-\w])disabled=\{[^}]*writeState === "paused"/, `${page}: paused must not use native disabled`);
    assert.match(b, /aria-disabled=\{writeState === "paused"/, `${page}: aria-disabled when paused`);
    assert.match(b, /aria-describedby=\{writeState === "paused" \? "write-paused-reason" : undefined\}/, `${page}: describedby the banner`);
    assert.match(b, /if \(writeState === "paused"\) return;/, `${page}: click blocked while paused`);
  }
});
