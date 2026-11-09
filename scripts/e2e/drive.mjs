/**
 * Drive every service page like a user: connect the injected wallet, then press each
 * action button in order until nothing new is enabled. Records API answers per click.
 * Usage: E2E_KEY=<fresh key, env only> PAGES=/stamp,/batch node scripts/e2e/drive.mjs
 */
import { chromium } from "playwright";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { attach, makeSigner } from "./provider.mjs";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { Wallet } = require("ethers");

const BASE = process.env.BASE ?? "https://qvitrn.vercel.app";
const ALL = ["/start", "/", "/stamp", "/batch", "/rollup", "/job", "/relay", "/escrow", "/tescrow", "/tthreshold", "/ladder", "/custody", "/migrate", "/guard", "/jobbatch", "/attest", "/auction2", "/bridge-fraud", "/royalty-gate", "/segwit", "/cage", "/check", "/consume", "/fault", "/offer"];
const PAGES = process.env.PAGES ? process.env.PAGES.split(",") : ALL;
const SKIP = /^(Use account|MetaMask|New nonce|All 24|Free|Uses QVUSD|Your wallet signs|Read and check|Needs a second signer|Pay 1 and open|Run the 24 checks|Embedded wallet|Disconnect)$/;
const key = process.env.E2E_KEY ?? Wallet.createRandom().privateKey;
const signer = makeSigner(key, { rejectSign: process.env.REJECT === "1" });
const browser = await chromium.launch();
const context = await browser.newContext();
await attach(context, signer);
const report = { evm: signer.wallet.address.toLowerCase(), base: BASE, at: new Date().toISOString(), pages: [] };

for (const path of PAGES) {
  const page = await context.newPage();
  const net = [];
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
  page.on("response", async (r) => {
    const u = r.url();
    if (!/\/api\/|_serverFn|createServerFn/.test(u)) return;
    let body = "";
    try { body = (await r.text()).slice(0, 400); } catch {}
    net.push({ status: r.status(), url: u.replace(BASE, "").slice(0, 80), body });
  });
  const steps = [];
  const t0 = Date.now();
  try {
    await page.goto(BASE + path, { waitUntil: "networkidle", timeout: 45000 });
    await page.waitForTimeout(800);
    const mm = page.locator("main button", { hasText: /^MetaMask$/ });
    if (await mm.count()) { await mm.first().click(); await page.waitForTimeout(4000); steps.push("connect"); }
    const clicked = new Set();
    for (let round = 0; round < 12; round++) {
      const buttons = page.locator("main button:enabled");
      const n = await buttons.count();
      let target = -1, label = "";
      for (let i = 0; i < n; i++) {
        const t = (await buttons.nth(i).innerText().catch(() => "")).trim();
        if (!t || SKIP.test(t) || clicked.has(t)) continue;
        target = i; label = t; break;
      }
      if (target < 0) break;
      clicked.add(label);
      const before = net.length;
      const s0 = Date.now();
      await buttons.nth(target).click({ timeout: 5000 }).catch((e) => errors.push("click " + label + ": " + e.message.slice(0, 80)));
      await page.waitForLoadState("networkidle", { timeout: 90000 }).catch(() => {});
      await page.waitForTimeout(1500);
      // wait while any button says busy
      for (let w = 0; w < 60; w++) {
        const busy = await page.locator("main button", { hasText: /…|Waiting|Running|Checking|Proving|Anchoring|Submitting/ }).count();
        if (!busy) break;
        await page.waitForTimeout(2000);
      }
      steps.push({ click: label, ms: Date.now() - s0, api: net.slice(before).map((x) => `${x.status} ${x.url} ${x.body.slice(0, 220)}`) });
    }
  } catch (e) { errors.push("drive: " + e.message.slice(0, 160)); }
  const text = await page.locator("main").innerText().catch(() => "");
  const tail = text.split("\n").filter((l) => /refus|fail|error|not |cannot|can't|denied|invalid|limit|sequence|SUCCESS|anchored|Stamped|verified|ok/i.test(l)).slice(-14);
  report.pages.push({ path, ms: Date.now() - t0, steps, errors, notes: tail });
  console.log(`\n=== ${path} (${Date.now() - t0}ms) errors=${errors.length}`);
  for (const s of steps) console.log(typeof s === "string" ? s : `  > ${s.click} [${s.ms}ms]\n` + s.api.map((a) => "      " + a).join("\n"));
  for (const l of tail) console.log("   | " + l.slice(0, 200));
  await page.close();
}
await browser.close();
writeFileSync(process.env.OUT ?? `/workspace/e2e/drive-${Date.now()}.json`, JSON.stringify(report, null, 2));
process.exit(0);
