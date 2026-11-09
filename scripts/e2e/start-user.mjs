/**
 * Fresh public user on /start: new ECDSA key (MetaMask stand-in, or the built-in browser wallet),
 * Set up, then every service recipe. Writes JSON results with evidence.
 *   node scripts/e2e/start-user.mjs <base> <out.json> [metamask|browser] [only-ids,comma]
 */
import { createRequire } from "node:module";
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { attach, makeSigner } from "./provider.mjs";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { chromium } = require("playwright");
const { Wallet } = require("ethers");

const base = process.argv[2] ?? "http://localhost:8080";
const out = process.argv[3] ?? "/workspace/e2e-start.json";
const mode = process.argv[4] ?? "metamask";
const only = (process.argv[5] ?? "").split(",").filter(Boolean);
const shots = out.replace(/\.json$/, "-shots");
mkdirSync(shots, { recursive: true });

const secretFile = "/workspace/secrets/e2e-fresh-keys.json";
const store = existsSync(secretFile) ? JSON.parse(readFileSync(secretFile, "utf8")) : {};
// E2E_REUSE=<label>: a wallet the faucet contract already set up (keys file entry with pqSeedHex),
// for runs after the desk's 24-hour setup cap is used up. The lattice seed goes into the page's storage.
const reuse = process.env.E2E_REUSE ? store[process.env.E2E_REUSE] : null;
const fresh = reuse ? new Wallet(reuse.privateKey) : Wallet.createRandom();
if (!reuse) {
  store[`start-${Date.now()}`] = { address: fresh.address, privateKey: fresh.privateKey, mode };
  writeFileSync(secretFile, JSON.stringify(store, null, 2), { mode: 0o600 });
}

const t0 = Date.now();
const log = [];
const note = (s) => { const line = `${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`; log.push(line); console.log(line); };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
let signer = null;
if (mode === "metamask") {
  signer = makeSigner(fresh.privateKey);
  await attach(context, signer);
}
if (reuse) await context.addInitScript(([k, v]) => localStorage.setItem(k, v), [`qvitrn.pq65.${fresh.address.toLowerCase()}`, reuse.pqSeedHex]);
const page = await context.newPage();
const consoleErrors = [];
page.on("pageerror", (e) => consoleErrors.push(String(e).slice(0, 200)));
await page.goto(`${base}/start`, { waitUntil: "networkidle", timeout: 90_000 });
await page.screenshot({ path: `${shots}/00-start.png`, fullPage: false });

await page.getByRole("button", { name: mode === "metamask" ? /Connect MetaMask/ : /browser wallet/ }).click();
await page.getByText(/Wallet 0x/).waitFor({ timeout: 60_000 });
const evm = ((await page.getByText(/Wallet 0x/).textContent()) ?? "").match(/0x[0-9a-f]{40}/)?.[0];
note(`connected ${evm}`);

const setupBtn = page.getByRole("button", { name: /Set up this wallet/ });
await page.waitForTimeout(3000); // let the page read the wallet's status first
if ((await setupBtn.count()) && (await setupBtn.isEnabled())) await setupBtn.click();
await page.getByRole("button", { name: /Set up ✓/ }).waitFor({ timeout: 240_000 }).catch(() => {});
const setupText = await page.locator("section").nth(1).innerText();
note(`setup: ${setupText.replace(/\s+/g, " ").slice(0, 300)}`);
const setupLinks = await page.locator("section").nth(1).locator("a").evaluateAll((as) => as.map((a) => a.href));
await page.screenshot({ path: `${shots}/01-setup.png`, fullPage: false });
const ready = await page.getByRole("button", { name: /Set up ✓/ }).count();
if (!ready) {
  note("SETUP FAILED");
}

const results = [];
const ids = await page.locator("[data-recipe]").evaluateAll((els) => els.map((e) => e.getAttribute("data-recipe")));
for (const id of ids) {
  if (only.length && !only.includes(id)) continue;
  const li = page.locator(`[data-recipe="${id}"]`);
  const started = Date.now();
  await li.getByRole("button", { name: /^(Run|Retry|Run again)$/ }).click().catch(() => {});
  await page.waitForFunction((rid) => { const s = document.querySelector(`[data-recipe="${rid}"]`)?.getAttribute("data-state"); return s === "ok" || s === "fail"; }, id, { timeout: 300_000 }).catch(() => {});
  const state = await li.getAttribute("data-state");
  const text = (await li.innerText()).replace(/\s+/g, " ");
  const links = await li.locator("a").evaluateAll((as) => as.map((a) => a.href).filter((h) => !h.startsWith(location.origin)));
  await li.screenshot({ path: `${shots}/svc-${id}.png` }).catch(() => {});
  results.push({ id, state, ms: Date.now() - started, text: text.slice(0, 600), links });
  note(`${id}: ${state} (${((Date.now() - started) / 1000).toFixed(1)}s) ${text.slice(0, 220)}`);
}
await page.screenshot({ path: `${shots}/99-final.png`, fullPage: true });
const status = await (await fetch(`${base}/api/onboard?evm=${evm}`)).json().catch(() => ({}));
writeFileSync(out, JSON.stringify({ base, mode, evm, accountId: status.status?.accountId, finalStatus: status.status, setupText, setupLinks, results, consoleErrors, signerCalls: signer?.log ?? [], log, at: new Date().toISOString() }, null, 2));
note(`PASS ${results.filter((r) => r.state === "ok").length}/${results.length}`);
await browser.close();
