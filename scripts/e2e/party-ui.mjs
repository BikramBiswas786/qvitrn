/**
 * Two-wallet UI test, the way two people use it: two separate browser contexts, each with its own
 * fresh MetaMask-style wallet (injected EIP-1193), each sets up on /start, then
 *   /bridge-fraud?mode=two : A opens a claim, B challenges it from its own browser and wins the bond;
 *   /royalty-gate?mode=two : A anchors a checkpoint and offers a royalty to B's address, B collects.
 *   node scripts/e2e/party-ui.mjs <base> <out.json>
 */
import { createRequire } from "node:module";
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { attach, makeSigner } from "./provider.mjs";
import { deskHeader } from "./onboard-client.mjs";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { chromium } = require("playwright");
const { Wallet } = require("ethers");
const base = process.argv[2] ?? "http://localhost:8080";
const out = process.argv[3] ?? "/workspace/e2e/party-ui.json";
const shots = out.replace(/\.json$/, "-shots");
mkdirSync(shots, { recursive: true });
const secretFile = process.env.E2E_KEYS_FILE ?? "/workspace/secrets/e2e-fresh-keys.json";
const store = existsSync(secretFile) ? JSON.parse(readFileSync(secretFile, "utf8")) : {};
const R = { base, at: new Date().toISOString(), steps: [] };
const t0 = Date.now();
const rec = (k, v) => { R.steps.push({ k, t: ((Date.now() - t0) / 1000).toFixed(1), ...v }); console.log(k, JSON.stringify(v).slice(0, 500)); writeFileSync(out, JSON.stringify(R, null, 1)); };
const browser = await chromium.launch();

// E2E_REUSE=labelA,labelB: wallets the faucet contract already set up (after the desk's 24-hour cap).
const reuse = (process.env.E2E_REUSE ?? "").split(",").filter(Boolean).map((l) => store[l]);
async function person(name) {
  const r0 = reuse[name === "A" ? 0 : 1];
  const w = r0 ? new Wallet(r0.privateKey) : Wallet.createRandom();
  if (!r0) {
    store[`party-ui-${name}-${Date.now()}`] = { address: w.address, privateKey: w.privateKey, mode: "metamask" };
    writeFileSync(secretFile, JSON.stringify(store, null, 2), { mode: 0o600 });
  }
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  if (r0) await context.addInitScript(([k, v]) => localStorage.setItem(k, v), [`qvitrn.pq65.${w.address.toLowerCase()}`, r0.pqSeedHex]);
  await attach(context, makeSigner(w.privateKey));
  if (process.env.QV_DESK === "1") {
    const h = deskHeader();
    await context.route(`${new URL(base).origin}/api/**`, (route) => route.continue({ headers: { ...route.request().headers(), ...h } }));
  }
  const page = await context.newPage();
  page.setDefaultTimeout(90_000);
  await page.goto(`${base}/start`, { waitUntil: "networkidle", timeout: 90_000 });
  await page.getByRole("button", { name: /Connect MetaMask/ }).first().click();
  await page.getByTestId("wallet-line").first().waitFor();
  await page.getByTestId("wallet-line").first().waitFor();
  await page.waitForTimeout(2500);
  const setup = page.getByRole("button", { name: /Set up this wallet/ });
  if (await setup.count()) await setup.first().click();
  await page.waitForFunction(() => /account 0\.0\.\d+/.test(document.querySelector('[data-testid="wallet-line"]')?.textContent ?? ""), null, { timeout: 240_000 });
  const line = ((await page.getByTestId("wallet-line").first().textContent()) ?? "").replace(/\s+/g, " ");
  const evidence = await page.locator("a[href*='hashscan'], a[href*='mirrornode']").evaluateAll((as) => as.map((a) => a.href));
  const faucetPanel = ((await page.getByTestId("faucet-panel").textContent().catch(() => "")) ?? "").replace(/\s+/g, " ");
  rec(`setup-${name}`, { evm: w.address, line: line.slice(0, 220), faucetPanel: faucetPanel.slice(0, 300), evidence });
  await page.screenshot({ path: `${shots}/${name}-01-setup.png`, fullPage: true });
  return { name, w, page, evm: w.address.toLowerCase(), account: line.match(/account (0\.0\.\d+)/)?.[1] ?? "" };
}

async function waitNote(page, re) {
  await page.waitForFunction((src) => new RegExp(src).test(document.querySelector('[data-testid="party-note"]')?.textContent ?? ""), re.source, { timeout: 240_000 });
  return ((await page.getByTestId("party-note").textContent()) ?? "").replace(/\s+/g, " ");
}
async function links(page, sel) {
  return page.locator(`${sel} a`).evaluateAll((as) => as.map((a) => a.href).filter((h) => /hashscan|mirrornode/.test(h)));
}

const A = await person("A");
const B = await person("B");

// Bridge
await A.page.goto(`${base}/bridge-fraud?mode=two`, { waitUntil: "networkidle" });
await A.page.getByTestId("two-wallet-bridge").waitFor();
await A.page.waitForFunction(() => /account 0\.0\.\d+/.test(document.querySelector('[data-testid="two-wallet-bridge"] [data-testid="wallet-line"]')?.textContent ?? ""), null, { timeout: 60_000 });
await A.page.getByTestId("party-claim").click();
const claimNote = await waitNote(A.page, /Claim open at main topic #\d+|failed|refused|not|Payment/);
const claimSeq = claimNote.match(/#(\d+)/)?.[1] ?? "";
const share = ((await A.page.getByTestId("party-share").textContent().catch(() => "")) ?? "").trim();
rec("bridge-A-claim", { note: claimNote, claimSeq, share, links: await links(A.page, '[data-testid="two-wallet-bridge"]') });
await A.page.screenshot({ path: `${shots}/A-02-bridge-claim.png`, fullPage: true });
// A tries to challenge itself (must be refused)
await A.page.getByTestId("party-challenge").click();
const selfNote = await waitNote(A.page, /cannot challenge|accepted|refused|failed/);
rec("bridge-A-self-challenge", { note: selfNote, refused: /cannot challenge/.test(selfNote) });
// B opens the share link in its own browser
await B.page.goto(`${base}/bridge-fraud?mode=two&claim=${claimSeq}`, { waitUntil: "networkidle" });
await B.page.waitForFunction(() => /account 0\.0\.\d+/.test(document.querySelector('[data-testid="two-wallet-bridge"] [data-testid="wallet-line"]')?.textContent ?? ""), null, { timeout: 60_000 });
await B.page.getByTestId("party-challenge").click();
const chNote = await waitNote(B.page, /Fraud proof accepted|refused|failed|cannot|closed|already/);
rec("bridge-B-challenge", { note: chNote, links: await links(B.page, '[data-testid="two-wallet-bridge"]') });
await B.page.screenshot({ path: `${shots}/B-03-bridge-challenge.png`, fullPage: true });
await B.page.getByTestId("party-challenge").click();
const ch2 = await waitNote(B.page, /already settled|settling|refused|failed|closed/);
rec("bridge-B-challenge-again", { note: ch2, refused: /already settled/.test(ch2) });

// Royalty
await A.page.goto(`${base}/royalty-gate?mode=two`, { waitUntil: "networkidle" });
await A.page.waitForFunction(() => /account 0\.0\.\d+/.test(document.querySelector('[data-testid="two-wallet-royalty"] [data-testid="wallet-line"]')?.textContent ?? ""), null, { timeout: 60_000 });
await A.page.getByTestId("party-checkpoint").click();
const cpNote = await waitNote(A.page, /Checkpoint anchored at main topic #\d+|refused|failed/);
rec("royalty-A-checkpoint", { note: cpNote, links: await links(A.page, '[data-testid="two-wallet-royalty"]') });
await A.page.getByTestId("party-beneficiary").fill(B.evm);
await A.page.getByTestId("party-offer").click();
const offNote = await waitNote(A.page, /offered to 0\.0\.\d+ at main topic #\d+|refused|failed|not set up/);
const offerSeq = offNote.match(/main topic #(\d+)/)?.[1] ?? "";
rec("royalty-A-offer", { note: offNote, offerSeq, links: await links(A.page, '[data-testid="two-wallet-royalty"]') });
await A.page.screenshot({ path: `${shots}/A-04-royalty-offer.png`, fullPage: true });
await A.page.getByTestId("party-collect").click();
const aCol = await waitNote(A.page, /Only the named beneficiary|Collected|refused|failed/);
rec("royalty-A-collect-refused", { note: aCol, refused: /Only the named beneficiary/.test(aCol) });
await B.page.goto(`${base}/royalty-gate?mode=two&offer=${offerSeq}`, { waitUntil: "networkidle" });
await B.page.waitForFunction(() => /account 0\.0\.\d+/.test(document.querySelector('[data-testid="two-wallet-royalty"] [data-testid="wallet-line"]')?.textContent ?? ""), null, { timeout: 60_000 });
await B.page.getByTestId("party-collect").click();
const bCol = await waitNote(B.page, /Collected \d+ QVUSD|refused|failed|Already/);
rec("royalty-B-collect", { note: bCol, links: await links(B.page, '[data-testid="two-wallet-royalty"]') });
await B.page.screenshot({ path: `${shots}/B-05-royalty-collect.png`, fullPage: true });
await B.page.getByTestId("party-collect").click();
const bCol2 = await waitNote(B.page, /Already collected|collecting|refused|failed/);
rec("royalty-B-collect-again", { note: bCol2, refused: /Already collected/.test(bCol2) });

const st = (k) => R.steps.find((s) => s.k === k);
R.pass = [/Claim open/.test(st("bridge-A-claim").note), st("bridge-A-self-challenge").refused, /Fraud proof accepted/.test(st("bridge-B-challenge").note), st("bridge-B-challenge-again").refused, /Checkpoint anchored/.test(st("royalty-A-checkpoint").note), /offered to/.test(st("royalty-A-offer").note), st("royalty-A-collect-refused").refused, /Collected/.test(st("royalty-B-collect").note), st("royalty-B-collect-again").refused].every(Boolean);
writeFileSync(out, JSON.stringify(R, null, 1));
console.log("PASS", R.pass);
await browser.close();
process.exit(0);
