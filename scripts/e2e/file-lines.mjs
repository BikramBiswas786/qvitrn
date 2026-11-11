/**
 * The shared file seal on integrity, custody, and job pages.
 *   node scripts/e2e/file-lines.mjs http://127.0.0.1:8093
 */
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";

const require = createRequire(new URL("../../package.json", import.meta.url));
const { chromium } = require("playwright");

const base = process.argv[2] ?? "http://127.0.0.1:8093";
const out = "/workspace/artifacts/e2e";
mkdirSync(out, { recursive: true });
const errors = [];
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.setDefaultTimeout(120_000);
page.on("pageerror", (err) => errors.push(String(err).slice(0, 240)));

for (const path of ["/stamp", "/seal", "/custody", "/escrow", "/job", "/tthreshold", "/batch"]) {
  const res = await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded", timeout: 45_000 });
  const status = res?.status() ?? 0;
  const box = await page.getByTestId("file-vault").count();
  const price = await page.getByTestId("file-vault-price").innerText().catch(() => "");
  if (status >= 400 || box !== 1 || !price.includes("Local seal and open: 0")) errors.push(`${path} status ${status} boxes ${box} price ${price.slice(0, 80)}`);
  console.log(path, status, "box", box);
}

await page.goto(`${base}/stamp`, { waitUntil: "networkidle", timeout: 90_000 });
await page.getByTestId("file-vault-key").click();
await page.getByText("Fingerprint").waitFor({ timeout: 120_000 });
await page.getByTestId("file-vault-file").setInputFiles({
  name: "clause.txt",
  mimeType: "text/plain",
  buffer: Buffer.from("The stamp is the hash. This sentence is the file."),
});
await page.getByTestId("file-vault-seal").waitFor({ state: "visible" });
const enabled = await page.waitForFunction(() => {
  const button = document.querySelector("[data-testid=file-vault-seal]");
  return button instanceof HTMLButtonElement && !button.disabled;
}, null, { timeout: 20_000 }).then(() => true).catch(() => false);
if (!enabled) {
  const text = await page.getByTestId("file-vault").innerText();
  errors.push(`seal stayed disabled: ${text.slice(0, 400)}`);
} else {
  await page.getByTestId("file-vault-seal").click();
  await page.getByTestId("file-vault-invoice").waitFor({ timeout: 120_000 });
  await page.getByTestId("file-vault-save").waitFor();
  const invoice = await page.getByTestId("file-vault-invoice").innerText();
  if (!invoice.includes("Local seal") || !/\b0\b/.test(invoice)) errors.push(`invoice ${invoice}`);
  console.log(invoice.replace(/\s+/g, " ").slice(0, 200));
  await page.goto(`${base}/custody`, { waitUntil: "networkidle", timeout: 90_000 });
  await page.getByText("Fingerprint").waitFor({ timeout: 30_000 });
}

writeFileSync(`${out}/file-lines.json`, JSON.stringify({ errors }, null, 2));
await browser.close();
if (errors.length) {
  console.error(errors);
  process.exit(1);
}
console.log("ok");
