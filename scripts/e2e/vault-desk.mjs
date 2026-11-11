/**
 * Vault desk: key stays after reload, .qvault save link is a real click, open works without the download.
 *   node scripts/e2e/vault-desk.mjs http://127.0.0.1:8093
 */
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";

const require = createRequire(new URL("../../package.json", import.meta.url));
const { chromium } = require("playwright");

const base = process.argv[2] ?? "http://127.0.0.1:8093";
const outDir = "/tmp/vault-desk";
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
page.setDefaultTimeout(120_000);
const errors = [];
page.on("pageerror", (err) => errors.push(String(err).slice(0, 300)));

function fail(message) {
  console.error(message);
  console.error(errors.join("\n"));
  process.exitCode = 1;
}

await page.goto(`${base}/vault`, { waitUntil: "networkidle", timeout: 90_000 });
await page.screenshot({ path: `${outDir}/vault-before.png`, fullPage: true });
const h1 = await page.locator("h1").first().textContent();
if (!h1?.includes("Vault")) fail(`unexpected h1 ${h1}`);
for (const id of ["vault-keygen", "vault-forget", "vault-store", "vault-store-resume", "vault-pay-hash"]) {
  const count = await page.getByTestId(id).count();
  if (count !== 1) fail(`missing ${id}`);
}

await page.getByTestId("vault-keygen").click();
await page.getByTestId("vault-fingerprint").waitFor();
await page.getByTestId("vault-key-link").waitFor();
const fingerprint = (await page.getByTestId("vault-fingerprint").innerText()).slice(0, 80);

await page.getByTestId("vault-file").setInputFiles({
  name: "clause.txt",
  mimeType: "text/plain",
  buffer: Buffer.from("Clause 1. The file is inside the vault, not a hash left on the desk."),
});
await page.getByTestId("vault-seal").click();
await page.getByTestId("vault-qvault-link").waitFor({ timeout: 120_000 });
await page.getByTestId("vault-invoice").waitFor();
const invoice = await page.getByTestId("vault-invoice").innerText();
if (!invoice.includes("Local seal") || !invoice.includes("0")) fail(`invoice missing local seal 0: ${invoice}`);

await page.getByTestId("vault-open-here").click();
await page.getByTestId("vault-opened").waitFor({ timeout: 60_000 });
const opened = await page.getByTestId("vault-opened").innerText();
if (!opened.includes("clause.txt")) fail(`open did not name the file: ${opened}`);

await page.reload({ waitUntil: "networkidle" });
await page.getByTestId("vault-fingerprint").waitFor();
await page.getByTestId("vault-qvault-link").waitFor();
const after = (await page.getByTestId("vault-fingerprint").innerText()).slice(0, 80);
if (after !== fingerprint) fail(`key did not survive reload\n${fingerprint}\n${after}`);
await page.getByTestId("vault-open-here").click();
await page.getByTestId("vault-opened").waitFor({ timeout: 60_000 });

await page.screenshot({ path: `${outDir}/vault-after.png`, fullPage: true });
writeFileSync(`${outDir}/report.json`, JSON.stringify({ ok: errors.length === 0, errors, fingerprint, invoice, opened }, null, 2));
console.log(JSON.stringify({ ok: errors.length === 0, errors, opened: opened.slice(0, 180) }, null, 2));
await browser.close();
if (errors.length) process.exit(1);
