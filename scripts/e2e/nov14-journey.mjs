/**
 * New-user journey on the live site after the Nov 2026 additions: a brand-new wallet (injected
 * EIP-1193 provider standing in for MetaMask) sets up on /start (faucet), receives testnet HBAR
 * from a desk test wallet (stand-in for the Hedera portal), swaps 1 HBAR for QVUSD on /swap,
 * seals and opens a file on /vault (local, then the paid Hedera copy and open-from-Hedera),
 * runs the Action Guard and Recovery demos, opens Pitch, and walks every left-rail link with
 * page errors, console errors and failed same-origin requests recorded.
 *   BASE=https://qvitrn.vercel.app OUT=/workspace/e2e/nov14/journey FUNDER=/path/payer.json node scripts/e2e/nov14-journey.mjs
 * Keys: the fresh key goes to /workspace/secrets (box only). Nothing secret is printed.
 */
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { attach, makeSigner } from "./provider.mjs";
import { deskHeader } from "./onboard-client.mjs";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { chromium } = require("playwright");
const { Wallet, JsonRpcProvider, parseEther } = require("ethers");

const BASE = (process.env.BASE ?? "https://qvitrn.vercel.app").replace(/\/$/, "");
const OUT = process.env.OUT ?? "/workspace/e2e/nov14/journey";
const ONLY = (process.env.ONLY ?? "").split(",").filter(Boolean);
const M = "https://testnet.mirrornode.hedera.com/api/v1";
const TOKEN = "0.0.11345194";
mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
const log = [];
const note = (s) => { const line = `${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`; log.push(line); console.log(line); };
const checks = [];
const check = (name, ok, detail = "") => { checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 400) }); note(`${ok ? "PASS" : "FAIL"} ${name} ${String(detail).slice(0, 200)}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const secretFile = "/workspace/secrets/e2e-fresh-keys.json";
const store = existsSync(secretFile) ? JSON.parse(readFileSync(secretFile, "utf8")) : {};
const reuse = process.env.E2E_REUSE ? store[process.env.E2E_REUSE] : null;
const fresh = reuse ? new Wallet(reuse.privateKey) : Wallet.createRandom();
if (!reuse) { store[`nov14-${Date.now()}`] = { address: fresh.address, privateKey: fresh.privateKey, mode: "journey" }; writeFileSync(secretFile, JSON.stringify(store, null, 2), { mode: 0o600 }); }
const evm = fresh.address.toLowerCase();
note(`wallet ${evm}`);

const acct = async () => { const r = await fetch(`${M}/accounts/${evm}?transactions=false`); if (!r.ok) return null; const a = await r.json(); return { id: a.account, hbar: a.balance.balance / 1e8, qv: (a.balance.tokens ?? []).find((t) => t.token_id === TOKEN)?.balance ?? 0 }; };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const signer = makeSigner(fresh.privateKey);
await attach(context, signer);
// QV_DESK=1: repeat runs from one machine send the desk stress header (same-origin /api only), as user-all does,
// so the per-IP faucet cap meant for real users does not stop the test. The key itself is never sent.
if (process.env.QV_DESK === "1") {
  const h = deskHeader();
  await context.route(`${BASE}/api/**`, (route) => route.continue({ headers: { ...route.request().headers(), ...h } }));
}
const pageErrors = [], consoleErrors = [], badRequests = [];
const page = await context.newPage();
page.setDefaultTimeout(120_000);
let where = "";
page.on("pageerror", (e) => pageErrors.push({ where, e: String(e).slice(0, 300) }));
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push({ where, e: m.text().slice(0, 300) }); });
page.on("response", (r) => { const u = r.url(); if (u.startsWith(BASE) && r.status() >= 400) badRequests.push({ where, url: u.slice(BASE.length, BASE.length + 120), status: r.status() }); });
const go = async (path) => { where = path; const res = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle", timeout: 90_000 }); return res?.status() ?? 0; };
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false }).catch(() => {});
const connect = async () => {
  if (await page.getByTestId("wallet-line").count()) return;
  const btn = page.getByRole("button", { name: /Connect MetaMask/ }).first();
  if (await btn.count()) await btn.click();
  await page.getByText(/0x[0-9a-f]{40}/).first().waitFor({ timeout: 60_000 });
};
const want = (step) => !ONLY.length || ONLY.includes(step);

try {
  // 1. /start set-up from the faucet
  if (want("start")) {
    await go("/start"); await connect();
    const setupBtn = page.getByRole("button", { name: /Set up this wallet/ });
    await page.waitForTimeout(3000);
    if ((await setupBtn.count()) && (await setupBtn.isEnabled())) await setupBtn.click();
    let st = {};
    for (let i = 0; i < 60; i++) { st = await (await fetch(`${BASE}/api/onboard?evm=${evm}`)).json().catch(() => ({})); if (st.status?.bound) break; await sleep(3000); }
    await page.getByText(/2\. Set up ✓|2\. Set up √/).first().waitFor({ timeout: 30_000 }).catch(() => {});
    await shot("01-start");
    check("start: set up from faucet (bound, credit)", st.status?.bound && st.status?.credit >= 1, `credit ${st.status?.credit} qvusd ${st.status?.qvusd} hbar ${st.status?.hbar}`);
  }

  // 2. HBAR from a desk test wallet (portal stand-in), then /swap 1 HBAR -> QVUSD
  if (want("swap")) {
    const funder = JSON.parse(readFileSync(process.env.FUNDER, "utf8"));
    const rpc = new JsonRpcProvider("https://testnet.hashio.io/api", 296, { staticNetwork: true });
    const fw = new Wallet(funder.privateKey, rpc);
    const ftx = await fw.sendTransaction({ to: evm, value: parseEther(process.env.FUND_HBAR ?? "3") });
    const frc = await ftx.wait(1, 180_000);
    check("swap: wallet receives testnet HBAR (portal stand-in)", frc?.status === 1, ftx.hash);
    let before = await acct();
    for (let i = 0; i < 10 && (!before || before.hbar < 2); i++) { await sleep(3000); before = await acct(); }
    await go("/swap"); await connect();
    await page.waitForTimeout(2000);
    await page.getByRole("button", { name: /Swap 1 HBAR for/ }).click();
    const link = page.locator('a[href*="hashscan.io/testnet/transaction/0x"]');
    await link.first().waitFor({ timeout: 90_000 });
    const swapHash = (await link.first().textContent())?.trim();
    await shot("02-swap");
    let after = before;
    for (let i = 0; i < 20; i++) { await sleep(3000); after = await acct(); if (after && after.qv >= (before?.qv ?? 0) + 50) break; }
    check("swap: 1 HBAR -> 50 QVUSD on chain", after && after.qv - (before?.qv ?? 0) === 50, `${swapHash} qvusd ${before?.qv} -> ${after?.qv}, hbar ${before?.hbar} -> ${after?.hbar}`);
    const note2 = (await page.locator("main section").nth(1).innerText()).replace(/\s+/g, " ");
    check("swap: page reports the submitted swap, no error", /Submitted\./.test(note2) && !/stopped|did not|No wallet/i.test(note2), note2.slice(0, 200));
  }

  // 3. /vault: key, seal, open; paid Hedera copy; open from Hedera
  if (want("vault")) {
    await go("/vault"); await connect();
    const dl = page.waitForEvent("download");
    await page.getByTestId("vault-keygen").click();
    await dl.catch(() => null);
    await page.getByTestId("vault-fingerprint").waitFor();
    const body = Buffer.from(`Q-VITRN journey ${new Date().toISOString()}\nThe file itself goes in the vault.\n`);
    await page.getByTestId("vault-file").setInputFiles({ name: "journey.txt", mimeType: "text/plain", buffer: body });
    await page.waitForFunction(() => { const b = document.querySelector('[data-testid="vault-seal"]'); return b instanceof HTMLButtonElement && !b.disabled; });
    const dl2 = page.waitForEvent("download").catch(() => null);
    await page.getByTestId("vault-seal").click();
    await dl2;
    const vnote = (await page.getByTestId("vault-note").innerText()).replace(/\s+/g, " ");
    check("vault: sealed in browser", /Sealed \d+ bytes/.test(vnote), vnote.slice(0, 120));
    await page.getByTestId("vault-open-here").click();
    await page.getByTestId("vault-opened").waitFor({ timeout: 60_000 });
    const opened = (await page.getByTestId("vault-opened").innerText()).replace(/\s+/g, " ");
    check("vault: opened locally", /journey\.txt/.test(opened), opened.slice(0, 120));
    await page.reload({ waitUntil: "networkidle" }); where = "/vault";
    await page.waitForTimeout(4000);
    const storeBtn = page.getByTestId("vault-store");
    await page.waitForFunction(() => { const b = document.querySelector('[data-testid="vault-store"]'); return b instanceof HTMLButtonElement && !b.disabled; }, null, { timeout: 60_000 }).catch(() => {});
    if (await storeBtn.isEnabled()) {
      await storeBtn.click();
      await page.getByTestId("vault-stored").waitFor({ timeout: 300_000 }).catch(() => {});
      const stored = (await page.getByTestId("vault-stored").innerText().catch(() => "")).replace(/\s+/g, " ");
      const err = await page.getByTestId("vault-error").innerText().catch(() => "");
      const fileId = stored.match(/0\.0\.\d+/)?.[0];
      check("vault: paid 1 HBAR copy stored on Hedera", fileId && /key cleared/.test(stored), stored.slice(0, 200) || err.slice(0, 200));
      await shot("03-vault-stored");
      if (fileId) {
        await page.reload({ waitUntil: "networkidle" }); where = "/vault";
        await page.locator('input[name="file"]').fill(fileId);
        await page.getByRole("button", { name: "Open from Hedera" }).click();
        await page.getByTestId("vault-opened").waitFor({ timeout: 120_000 }).catch(() => {});
        const o2 = (await page.getByTestId("vault-opened").innerText().catch(() => "")).replace(/\s+/g, " ");
        check("vault: open from Hedera file returns the original", /journey\.txt/.test(o2), `${fileId} ${o2.slice(0, 120)}`);
      }
    } else {
      check("vault: store button enabled (needs >=1.2 HBAR)", false, `hbar ${(await acct())?.hbar}`);
    }
  }

  // 4. Action Guard
  if (want("guard")) {
    await go("/action-guard");
    await page.getByRole("button", { name: /Run the safe synthetic walkthrough/ }).click();
    await page.waitForTimeout(3000);
    const status = await page.locator('[role="status"]').first().innerText();
    await shot("04-action-guard");
    check("action guard: walkthrough reaches MOCK_STAGED", /MOCK_STAGED/.test(status), status.slice(0, 200));
  }

  // 5. Recovery lab
  if (want("recovery")) {
    await go("/recovery");
    await page.getByRole("button", { name: /Run the synthetic recovery/ }).click();
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /Download this run's report/.test(b.textContent ?? "") && !b.disabled), null, { timeout: 120_000 }).catch(() => {});
    const ok = await page.getByRole("button", { name: /Download this run's report/ }).isEnabled();
    const text = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    await shot("05-recovery");
    check("recovery: synthetic recovery runs to a report", ok, (text.match(/(PASS|FAIL|recovered|opened)[^.]{0,120}/i) ?? [""])[0]);
  }

  // 6. Pitch
  if (want("pitch")) {
    const s = await go("/pitch");
    const h1 = await page.locator("h1").first().innerText().catch(() => "");
    await shot("06-pitch");
    check("pitch: loads", s === 200 && h1.length > 0, `${s} ${h1}`);
  }

  // 7. Every left-rail link
  if (want("rail")) {
    await go("/");
    const hrefs = await page.evaluate(() => [...new Set([...document.querySelectorAll("aside a[href^='/'], nav a[href^='/']")].map((a) => a.getAttribute("href").split("#")[0]))]);
    note(`rail links ${hrefs.length}`);
    const rail = [];
    for (const h of hrefs) {
      if (/\.(zip|pdf|xlsx|json|txt|mjs)$/i.test(h)) {
        const r = await fetch(`${BASE}${h}`, { method: "GET" }).catch(() => null);
        rail.push({ path: h, status: r?.status ?? 0, h1: "(download)", bytes: Number(r?.headers.get("content-length") ?? 0), pageErrors: 0, consoleErrors: 0, badRequests: 0 });
        continue;
      }
      const pe = pageErrors.length, ce = consoleErrors.length, br = badRequests.length;
      const s = await go(h).catch(() => 0);
      await page.waitForTimeout(800);
      const h1 = await page.locator("h1:not(aside h1)").first().innerText().catch(() => "");
      rail.push({ path: h, status: s, h1: h1.slice(0, 60), pageErrors: pageErrors.length - pe, consoleErrors: consoleErrors.length - ce, badRequests: badRequests.length - br });
    }
    writeFileSync(`${OUT}/rail.json`, JSON.stringify(rail, null, 1));
    const bad = rail.filter((r) => r.status !== 200 || !r.h1 || r.pageErrors || r.consoleErrors || r.badRequests);
    check(`rail: ${rail.length} pages load with h1, no page/console errors, no failed requests`, bad.length === 0, JSON.stringify(bad).slice(0, 400));
  }
} catch (err) {
  check("journey threw", false, err instanceof Error ? err.message : String(err));
  await shot("zz-fail");
}
writeFileSync(`${OUT}/report.json`, JSON.stringify({ base: BASE, evm, at: new Date().toISOString(), checks, pageErrors, consoleErrors, badRequests, log }, null, 1));
note(`checks ${checks.filter((c) => c.ok).length}/${checks.length} pass; pageErrors ${pageErrors.length} consoleErrors ${consoleErrors.length} badRequests ${badRequests.length}`);
await browser.close();
process.exit(checks.every((c) => c.ok) ? 0 : 1);
