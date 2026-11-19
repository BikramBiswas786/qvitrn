/**
 * Public user with no third-party extension.
 * Midnight Run cuts an epoch. Membership proves once and checks a pack.
 * An injected API-4 wallet is refused on the wrong network, does not send at zero DUST, and disconnects.
 * Person 3 keeps the Hedera setup copy. Person 2 does not show the Hedera token id.
 *
 *   node scripts/e2e/public-use.mjs [base]
 */
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";

const base = process.argv[2] ?? "http://127.0.0.1:8091";
const out = process.env.OUT ?? "/tmp/public-use.json";
const results = [];
const fails = [];

function check(name, ok, detail = "") {
  const row = { name, ok, detail: String(detail).slice(0, 400) };
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + String(detail).replace(/\s+/g, " ").slice(0, 180) : ""}`);
  results.push(row);
  if (!ok) fails.push(row);
}

function midnightWallet(networkId, dust = "0") {
  return `(() => {
    const networkId = ${JSON.stringify(networkId)};
    const dust = ${dust}n;
    window.midnight = {
      lace: {
        name: "Lace",
        rdns: "io.lace.wallet",
        apiVersion: "4.0.0",
        connect: async () => ({
          getConnectionStatus: async () => ({ status: "connected", networkId }),
          getUnshieldedAddress: async () => ({ unshieldedAddress: "mn_addr_preview_public" }),
          getDustAddress: async () => ({ dustAddress: "mn_dust_preview_public" }),
          getDustBalance: async () => ({ balance: dust, cap: 1000000000000000n }),
          getUnshieldedBalances: async () => ({ tNIGHT: 0n }),
          signData: async () => new Uint8Array([1, 2, 3]),
          makeTransfer: async () => { throw new Error("transfer should not be called"); },
          submitTransaction: async () => { throw new Error("submit should not be called"); },
        }),
      },
      old: { name: "OldLace", rdns: "io.old", apiVersion: "3.1.0", connect: async () => { throw new Error("old"); } },
    };
  })()`;
}

async function ready(page) {
  await page.waitForFunction(() => document.documentElement.dataset.qvitrn === "live", null, { timeout: 30_000 });
}
const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));

await page.goto(`${base}/start`, { waitUntil: "domcontentloaded", timeout: 60_000 });
await ready(page);
await page.getByTestId("midnight-paths").waitFor({ timeout: 20_000 });
const startMain = await page.locator("main").innerText();
check("midnight start has no QVUSD", !startMain.includes("QVUSD"), startMain.slice(0, 160));
const commitment = await page.getByTestId("midnight-commitment").innerText();
check("commitment is the sentence, not the seal", commitment.includes("not the whole seal JSON") && commitment.includes("epoch-commit.compact") && commitment.includes("6703ccf7091af2fe"), commitment.slice(0, 180));
check("phrase account is on the desk", (await page.getByTestId("midnight-phrase-account").count()) === 1);
const run = page.getByTestId("service-run").first();
check("midnight run is enabled", await run.isEnabled());
await run.click();
await page.waitForFunction(() => {
  const state = document.querySelector("[data-recipe]")?.getAttribute("data-state");
  return state === "ok" || state === "fail";
}, null, { timeout: 180_000 });
const state = await page.locator("[data-recipe]").first().getAttribute("data-state");
const cut = await page.locator("[data-recipe]").first().innerText();
check("browser epoch cut", state === "ok" && cut.includes("not a Preview transaction"), cut.slice(0, 240));
check("start page errors", errors.length === 0, errors.join(" | "));

await page.goto(`${base}/membership`, { waitUntil: "domcontentloaded" });
await ready(page);
await page.getByTestId("membership-enroll").click();
await page.getByText(/leaf 0/).waitFor();
await page.getByTestId("membership-prove").click();
await page.getByTestId("membership-result").waitFor();
const proved = await page.getByTestId("membership-result").innerText();
check("membership prove", /Membership held/.test(proved), proved);
await page.getByTestId("membership-check").click();
const packNote = await page.getByTestId("membership-check-note").innerText();
check("membership pack", /rebuilds the root|path matches/.test(packNote), packNote);
await page.getByTestId("membership-prove").click();
const again = await page.getByTestId("membership-result").innerText();
check("membership spent", /already spent/.test(again), again);

const api = await page.request.get(`${base}/api/membership`);
const apiBody = await api.json().catch(() => ({}));
check("membership api", api.ok() && apiBody.chainChecked === false && apiBody.deployed === false, JSON.stringify(apiBody).slice(0, 180));

await page.goto(`${base}/products`, { waitUntil: "domcontentloaded" });
await ready(page);
const products = await page.locator("main").innerText();
check("midnight products hide the hedera receipt", !products.includes("One ciphertext is on Hedera") && /without a wallet/i.test(products), products.slice(0, 180));

await page.goto(`${base}/guide`, { waitUntil: "domcontentloaded" });
await ready(page);
const guide = await page.locator("main").innerText();
check("midnight guide is its own manual", !guide.includes("QVUSD") && guide.includes("Run without a wallet"), guide.slice(0, 180));

await page.goto(`${base}/action-guard`, { waitUntil: "domcontentloaded" });
await ready(page);
const guard = await page.locator("main").innerText();
check("action guard page", (await page.locator("[data-page='action-guard']").count()) === 1);
check("midnight action guard does not say Hedera", !/hedera/i.test(guard), guard.slice(0, 180));
await page.goto(`${base}/swap`, { waitUntil: "domcontentloaded" });
await ready(page);
const swap = await page.locator("main").innerText();
check("midnight swap does not say Hedera", !/hedera/i.test(swap) && swap.includes("no token swap"), swap.slice(0, 180));
await page.goto(`${base}/recovery`, { waitUntil: "domcontentloaded" });
await ready(page);
check("recovery page", (await page.locator("[data-page='recovery']").count()) === 1);

await page.goto(`${base}/start`, { waitUntil: "domcontentloaded" });
await ready(page);
await page.getByRole("button", { name: "Use Person 3" }).click();
await page.locator("main").getByText("Person 3 is Hedera testnet").waitFor({ timeout: 15_000 });
const hedera = await page.locator("main").innerText();
check("hedera start keeps its setup", hedera.includes("QVUSD") && (await page.getByTestId("midnight-paths").count()) === 0, hedera.slice(0, 160));

await page.getByRole("button", { name: "Use Person 2" }).click();
await page.getByText("Start here · Person 2 · Starknet Sepolia").waitFor({ timeout: 15_000 });
const stark = await page.locator("main").innerText();
check("starknet start does not name the hedera token", !stark.includes("0.0.11345194") && !stark.includes("QVUSD"), stark.slice(0, 200));
const footer = await page.getByTestId("footer-chain").innerText();
check("starknet footer stays on its seat", !footer.includes("0.0.11345194") && footer.includes("Person 2"), footer);
await context.close();

{
  const wrong = await browser.newContext();
  await wrong.addInitScript(midnightWallet("mainnet"));
  const walletPage = await wrong.newPage();
  await walletPage.goto(`${base}/start`, { waitUntil: "domcontentloaded" });
  await ready(walletPage);
  await walletPage.getByRole("button", { name: /Connect Lace/ }).click();
  await walletPage.getByTestId("midnight-wallet-note").waitFor({ timeout: 10_000 });
  const note = await walletPage.getByTestId("midnight-wallet-note").innerText();
  check("wrong network refused", /not Preview/.test(note), note);
  check("wrong network stores nothing", (await walletPage.getByTestId("midnight-wallet-session").count()) === 0);
  await wrong.close();
}

{
  const preview = await browser.newContext();
  await preview.addInitScript(midnightWallet("preview", "0"));
  const walletPage = await preview.newPage();
  await walletPage.goto(`${base}/start`, { waitUntil: "domcontentloaded" });
  await ready(walletPage);
  await walletPage.getByRole("button", { name: /Connect Lace/ }).click();
  await walletPage.getByTestId("midnight-wallet-session").waitFor({ timeout: 10_000 });
  check("preview wallet connected", (await walletPage.getByTestId("midnight-dust-empty").count()) === 1);
  await walletPage.getByTestId("service-anchor").first().click();
  await walletPage.getByTestId("anchor-note").first().waitFor({ timeout: 15_000 });
  const anchor = await walletPage.getByTestId("anchor-note").first().innerText();
  check("zero dust does not send", /DUST is zero/.test(anchor) && !/Submitted/.test(anchor), anchor);
  await walletPage.getByTestId("midnight-disconnect").click();
  await walletPage.waitForTimeout(300);
  check("disconnect clears the session", (await walletPage.getByTestId("midnight-wallet-session").count()) === 0);
  await preview.close();
}

await browser.close();
writeFileSync(out, JSON.stringify({ base, fails, results }, null, 2));
if (fails.length) {
  console.log(`FAILED ${fails.length}/${results.length}`);
  process.exit(1);
}
console.log(`PASSED ${results.length}`);
