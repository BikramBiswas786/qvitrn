/**
 * Every sidebar route. Fails on a page error, a missing h1, or HTTP >= 400.
 *   node scripts/e2e/desk-walk.mjs https://qvitrn.vercel.app
 */
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";

const require = createRequire(new URL("../../package.json", import.meta.url));
const { chromium } = require("playwright");

const base = (process.argv[2] ?? "https://qvitrn.vercel.app").replace(/\/$/, "");
const outDir = "/workspace/artifacts/e2e";
mkdirSync(outDir, { recursive: true });

const paths = [
  "/",
  "/products",
  "/vault",
  "/swap",
  "/seal",
  "/verify",
  "/guide",
  "/compare",
  "/papers",
  "/start",
  "/stamp",
  "/batch",
  "/rollup",
  "/job",
  "/relay",
  "/escrow",
  "/tescrow",
  "/tthreshold",
  "/ladder",
  "/custody",
  "/migrate",
  "/guard",
  "/jobbatch",
  "/attest",
  "/auction2",
  "/bridge-fraud",
  "/royalty-gate",
  "/segwit",
  "/cage",
  "/stages",
  "/fault",
  "/check",
  "/consume",
  "/offer",
  "/ready",
  "/services",
  "/why",
  "/method",
  "/books",
  "/card",
  "/field",
  "/path",
  "/timeline",
  "/starstream",
  "/build",
];

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.setDefaultTimeout(40_000);
const rows = [];

for (const path of paths) {
  const errors = [];
  const onError = (err) => errors.push(String(err).slice(0, 240));
  page.on("pageerror", onError);
  let status = 0;
  try {
    const res = await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded", timeout: 45_000 });
    status = res?.status() ?? 0;
    await page.locator("h1").first().waitFor({ timeout: 20_000 });
  } catch (err) {
    errors.push(err instanceof Error ? err.message.slice(0, 200) : String(err));
  }
  const h1 = ((await page.locator("h1").first().textContent().catch(() => "")) ?? "").trim();
  page.off("pageerror", onError);
  const bad = status >= 400 || !h1 || errors.length > 0;
  rows.push({ path, status, h1: h1.slice(0, 80), errors });
  console.log(`${bad ? "FAIL" : "ok  "} ${status} ${path} ${h1.slice(0, 48)} ${errors[0] ?? ""}`);
}

await browser.close();
const failed = rows.filter((row) => row.status >= 400 || !row.h1 || row.errors.length);
writeFileSync(`${outDir}/desk-walk.json`, JSON.stringify({ base, failed: failed.length, rows }, null, 2));
console.log(`done ${rows.length} pages, failed ${failed.length}`);
if (failed.length) process.exit(1);
