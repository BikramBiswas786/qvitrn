/** Load every sidebar page as a fresh user and record what a user sees. */
import { chromium } from "playwright";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { attach, makeSigner } from "./provider.mjs";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { Wallet } = require("ethers");

const BASE = process.env.BASE ?? "https://qvitrn.vercel.app";
const PAGES = ["/", "/start", "/stamp", "/batch", "/rollup", "/job", "/relay", "/escrow", "/tescrow", "/tthreshold", "/ladder", "/custody", "/migrate", "/guard", "/jobbatch", "/attest", "/auction2", "/bridge-fraud", "/royalty-gate", "/segwit", "/cage", "/stages", "/fault", "/check", "/consume", "/offer", "/ready", "/guide", "/compare", "/papers", "/services"];
const key = process.env.E2E_KEY ?? Wallet.createRandom().privateKey;
const signer = makeSigner(key);
const browser = await chromium.launch();
const context = await browser.newContext();
await attach(context, signer);
const out = { evm: signer.wallet.address, pages: [] };
for (const path of PAGES) {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message.slice(0, 200)));
  page.on("console", (m) => m.type() === "error" && errors.push("console: " + m.text().slice(0, 200)));
  page.on("response", (r) => r.status() >= 400 && errors.push(`http ${r.status()} ${r.url().slice(0, 120)}`));
  const t0 = Date.now();
  let status = 0;
  try {
    const res = await page.goto(BASE + path, { waitUntil: "networkidle", timeout: 45000 });
    status = res?.status() ?? 0;
  } catch (e) { errors.push("goto: " + e.message.slice(0, 120)); }
  await page.waitForTimeout(1500);
  const buttons = await page.$$eval("main button", (bs) => bs.map((b) => `${b.disabled ? "[x]" : "[ ]"} ${b.innerText.trim().slice(0, 50)}`)).catch(() => []);
  const inputs = await page.$$eval("main input, main textarea, main select", (xs) => xs.length).catch(() => 0);
  const h1 = await page.$eval("h1", (h) => h.innerText.slice(0, 90)).catch(() => "");
  const walletBar = await page.$("text=MetaMask").then(Boolean).catch(() => false);
  out.pages.push({ path, status, ms: Date.now() - t0, h1, walletBar, inputs, buttons, errors });
  console.log(path, status, Date.now() - t0 + "ms", "btns", buttons.length, "errs", errors.length, h1);
  await page.close();
}
await browser.close();
writeFileSync(process.env.OUT ?? "/workspace/e2e/walk-pages.json", JSON.stringify(out, null, 2));
