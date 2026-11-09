/**
 * Fresh-user E2E, the way a person with only MetaMask uses the site.
 *   node scripts/e2e/user-all.mjs <base> <out.json> start|pages [metamask|browser]
 * start: /start → Connect → Set up → every service (Run each).
 * pages: /start → Connect → Set up, then every sidebar service page's "Run it with your wallet"
 *        panel (the wallet reconnects silently on each page), plus a load check of the info pages.
 * Fresh keys go to /workspace/secrets (box only), never into the repo.
 */
import { createRequire } from "node:module";
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { attach, makeSigner } from "./provider.mjs";
import { deskHeader } from "./onboard-client.mjs";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { chromium } = require("playwright");
const { Wallet } = require("ethers");

const base = process.argv[2] ?? "http://localhost:8080";
const out = process.argv[3] ?? "/workspace/e2e/user-all.json";
const what = process.argv[4] ?? "start";
const mode = process.argv[5] ?? "metamask";
const shots = out.replace(/\.json$/, "-shots");
mkdirSync(shots, { recursive: true });
const secretFile = "/workspace/secrets/e2e-fresh-keys.json";
const store = existsSync(secretFile) ? JSON.parse(readFileSync(secretFile, "utf8")) : {};
const fresh = Wallet.createRandom();
store[`user-all-${what}-${Date.now()}`] = { address: fresh.address, privateKey: fresh.privateKey, mode };
writeFileSync(secretFile, JSON.stringify(store, null, 2), { mode: 0o600 });

const t0 = Date.now();
const log = [];
const note = (s) => { const line = `${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`; log.push(line); console.log(line); };
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const signer = mode === "metamask" ? makeSigner(fresh.privateKey) : null;
if (signer) await attach(context, signer);
// QV_DESK=1: repeat test runs from one machine send the desk stress header (same-origin only) so
// the per-IP faucet cap, which is meant for real users, does not stop the test.
if (process.env.QV_DESK === "1") {
  const h = deskHeader();
  const origin = new URL(base).origin;
  await context.route(`${origin}/api/**`, (route) => route.continue({ headers: { ...route.request().headers(), ...h } }));
}
const page = await context.newPage();
page.setDefaultTimeout(60_000);
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(`${page.url()} ${String(e).slice(0, 200)}`));

await page.goto(`${base}/start`, { waitUntil: "networkidle", timeout: 90_000 });
await page.getByRole("button", { name: mode === "metamask" ? /Connect MetaMask/ : /browser wallet/ }).first().click();
await page.getByTestId("wallet-line").first().waitFor({ timeout: 60_000 });
const evm = ((await page.getByTestId("wallet-line").first().textContent()) ?? "").match(/0x[0-9a-f]{40}/)?.[0];
note(`connected ${evm}`);
const tSetup = Date.now();
await page.getByRole("button", { name: /Set up this wallet/ }).first().click();
// M2: the account number must appear without pressing refresh.
await page.waitForFunction(() => /account 0\.0\.\d+/.test(document.querySelector('[data-testid="wallet-line"]')?.textContent ?? ""), null, { timeout: 240_000 }).catch(() => {});
const line = ((await page.getByTestId("wallet-line").first().textContent()) ?? "").replace(/\s+/g, " ");
const accountId = line.match(/account (0\.0\.\d+)/)?.[1] ?? "";
const setupLinks = await page.locator("a[href*='hashscan']").evaluateAll((as) => as.map((a) => a.href));
note(`setup ${((Date.now() - tSetup) / 1000).toFixed(1)}s → ${line.slice(0, 200)}`);
await page.screenshot({ path: `${shots}/01-setup.png` });

// M4: reload, the wallet must come back without pressing Connect.
await page.reload({ waitUntil: "networkidle" });
const remembered = await page
  .waitForFunction(() => /account 0\.0\.\d+/.test(document.querySelector('[data-testid="wallet-line"]')?.textContent ?? ""), null, { timeout: 30_000 })
  .then(() => true)
  .catch(() => false);
note(`reload remembers wallet: ${remembered}`);

async function runIn(scope, id) {
  const li = scope.locator(`[data-recipe="${id}"]`).first();
  const started = Date.now();
  await li.getByRole("button", { name: /^(Run|Retry|Run again)$/ }).click({ timeout: 30_000 }).catch(() => {});
  await page.waitForFunction((rid) => { const s = document.querySelector(`[data-recipe="${rid}"]`)?.getAttribute("data-state"); return s === "ok" || s === "fail"; }, id, { timeout: 300_000 }).catch(() => {});
  const state = await li.getAttribute("data-state");
  const text = (await li.innerText()).replace(/\s+/g, " ");
  const links = await li.locator("a").evaluateAll((as) => as.map((a) => a.href).filter((h) => !h.startsWith(location.origin)));
  return { id, state, ms: Date.now() - started, text: text.slice(0, 700), links };
}

const results = [];
if (what === "start") {
  const ids = await page.locator("[data-recipe]").evaluateAll((els) => els.map((e) => e.getAttribute("data-recipe")));
  for (const id of ids) {
    const r = await runIn(page, id);
    await page.locator(`[data-recipe="${id}"]`).first().screenshot({ path: `${shots}/svc-${id}.png` }).catch(() => {});
    results.push(r);
    note(`${id}: ${r.state} (${(r.ms / 1000).toFixed(1)}s) ${r.text.slice(0, 200)}`);
  }
} else {
  const pages = [
    ["/", "desk"], ["/stamp", "stamp"], ["/batch", "batch"], ["/rollup", "rollup"], ["/job", "job"], ["/relay", "relay"], ["/escrow", "escrow"],
    ["/tescrow", "tescrow"], ["/tthreshold", "tthreshold"], ["/ladder", "ladder"], ["/custody", "custody"], ["/migrate", "migrate"], ["/guard", "guard"],
    ["/jobbatch", "jobbatch"], ["/attest", "attest"], ["/auction2", "auction2"], ["/bridge-fraud", "bridge"], ["/royalty-gate", "royalty"],
    ["/segwit", "witness"], ["/cage", "cage"], ["/fault", "fault"], ["/check", "check"], ["/consume", "consume"], ["/offer", "offer"],
  ];
  for (const [path, id] of pages) {
    await page.goto(`${base}${path}`, { waitUntil: "networkidle", timeout: 90_000 });
    const panel = page.locator("[data-quick-run]").first();
    const reconnected = await page.waitForFunction(() => /account 0\.0\.\d+/.test(document.querySelector('[data-quick-run] [data-testid="wallet-line"]')?.textContent ?? ""), null, { timeout: 30_000 }).then(() => true).catch(() => false);
    if (!reconnected) {
      await panel.getByRole("button", { name: mode === "metamask" ? /Connect MetaMask|Reconnect MetaMask/ : /browser wallet/ }).first().click().catch(() => {});
      await page.waitForFunction(() => /account 0\.0\.\d+/.test(document.querySelector('[data-quick-run] [data-testid="wallet-line"]')?.textContent ?? ""), null, { timeout: 30_000 }).catch(() => {});
    }
    const r = await runIn(panel, id);
    await panel.screenshot({ path: `${shots}/page-${id}.png` }).catch(() => {});
    results.push({ page: path, reconnected, ...r });
    note(`${path} [${id}] reconnected=${reconnected}: ${r.state} (${(r.ms / 1000).toFixed(1)}s) ${r.text.slice(0, 200)}`);
  }
  for (const path of ["/start", "/stages", "/ready", "/guide", "/compare", "/papers"]) {
    const resp = await page.goto(`${base}${path}`, { waitUntil: "networkidle", timeout: 90_000 }).catch(() => null);
    results.push({ page: path, id: "load", state: resp?.ok() ? "ok" : "fail", http: resp?.status() });
    note(`${path} load ${resp?.status()}`);
  }
}
const status = await (await fetch(`${base}/api/onboard?evm=${evm}`)).json().catch(() => ({}));
const pass = results.filter((r) => r.state === "ok").length;
writeFileSync(out, JSON.stringify({ base, what, mode, evm, accountId, setupLine: line, setupLinks, remembered, finalStatus: status.status, results, pageErrors, log, pass, total: results.length, at: new Date().toISOString() }, null, 2));
note(`PASS ${pass}/${results.length}`);
await browser.close();
