/**
 * Eight vault runs: two wallets, four connect cycles, two seals each.
 *   node scripts/e2e/vault-repeat.mjs http://127.0.0.1:8091
 * Does not write private keys.
 */
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { chromium } = require("playwright");

const base = process.argv[2] ?? "http://127.0.0.1:8091";
const outDir = "/tmp/vault-repeat";
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.setDefaultTimeout(45_000);
const errors = [];
page.on("pageerror", (err) => errors.push(String(err).slice(0, 300)));

const runs = [];
function log(line) {
  console.log(line);
  runs.push(line);
}

await page.goto(`${base}/vault`, { waitUntil: "networkidle", timeout: 90_000 });

async function evm() {
  const text = (await page.getByTestId("wallet-line").textContent().catch(() => "")) ?? "";
  return text.match(/0x[0-9a-f]{40}/)?.[0] ?? "";
}

async function connectSame() {
  await page.getByTestId("wallet-browser").click();
  await page.getByTestId("wallet-line").waitFor();
  return evm();
}

async function connectNew() {
  await page.getByTestId("wallet-browser-new").click();
  await page.getByTestId("wallet-line").waitFor();
  return evm();
}

async function disconnect() {
  await page.getByTestId("wallet-disconnect").click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="wallet-line"]'));
}

async function switchTo(address) {
  await page.locator(`[data-testid="wallet-switch"][data-address="${address}"]`).click();
  await page.waitForFunction((want) => (document.querySelector('[data-testid="wallet-line"]')?.textContent ?? "").includes(want), address);
  return evm();
}

async function ensureKey() {
  const missing = await page.getByText("No key in this tab").count();
  if (!missing) return;
  const download = page.waitForEvent("download");
  await page.getByTestId("vault-keygen").click();
  await download;
  await page.getByText(/Recipient /).waitFor();
}

async function vaultOnce(tag) {
  await ensureKey();
  await page.getByTestId("vault-file").setInputFiles({
    name: `note-${tag}.txt`,
    mimeType: "text/plain",
    buffer: Buffer.from(`Q-VITRN vault run ${tag}\n`),
  });
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-testid="vault-seal"]');
    return button instanceof HTMLButtonElement && !button.disabled;
  });
  const download = page.waitForEvent("download");
  await page.getByTestId("vault-seal").click();
  const file = await download;
  const note = (await page.getByTestId("vault-note").innerText()).replace(/\s+/g, " ");
  if (!/Sealed \d+ bytes/.test(note)) throw new Error(`${tag} seal: ${note}`);
  const qvault = await file.path();
  if (!qvault) throw new Error(`${tag} download missing`);
  await page.locator('input[accept*="qvault"]').setInputFiles(qvault);
  await page.getByTestId("vault-opened").waitFor();
  const opened = (await page.getByTestId("vault-opened").innerText()).replace(/\s+/g, " ");
  if (!/Opened/.test(opened)) throw new Error(`${tag} open: ${opened}`);
  const err = await page.getByTestId("vault-error").count();
  if (err) throw new Error(`${tag} error: ${await page.getByTestId("vault-error").innerText()}`);
  await page.getByRole("button", { name: "Seal another file" }).click();
  await page.waitForFunction(() => (document.querySelector('[data-testid="vault-note"]')?.textContent ?? "").includes("Cleared"));
  log(`ok ${tag} ${note.slice(0, 80)}`);
}

let failed = "";
try {
  const a1 = await connectSame();
  log(`session 1 wallet A ${a1}`);
  await vaultOnce("A1");
  await vaultOnce("A2");
  await disconnect();
  log("disconnected A");

  const a2 = await connectSame();
  if (a2 !== a1) throw new Error(`same wallet came back as ${a2}, expected ${a1}`);
  log(`session 2 same wallet ${a2}`);
  await vaultOnce("A3");
  await vaultOnce("A4");
  await disconnect();
  log("disconnected A again");

  const b1 = await connectNew();
  if (!b1 || b1 === a1) throw new Error(`new wallet was ${b1}, same as A`);
  log(`session 3 wallet B ${b1}`);
  await vaultOnce("B1");
  await vaultOnce("B2");
  await disconnect();
  log("disconnected B");

  const a3 = await switchTo(a1);
  if (a3 !== a1) throw new Error(`switch back returned ${a3}`);
  log(`session 4 wallet A again ${a3}`);
  await vaultOnce("A5");
  await vaultOnce("A6");
} catch (err) {
  failed = err instanceof Error ? err.message : String(err);
  log(`FAIL ${failed}`);
  await page.screenshot({ path: `${outDir}/fail.png`, fullPage: true }).catch(() => {});
}

if (errors.length) log(`page errors ${errors.join(" | ")}`);
writeFileSync(`${outDir}/log.txt`, runs.join("\n"));
await browser.close();
if (failed || errors.length) process.exit(1);
log("8 vault open-and-seal runs passed");
