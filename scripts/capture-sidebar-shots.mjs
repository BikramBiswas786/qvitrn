/**
 * Full-page screenshots of every Q-VITRN sidebar page.
 * Desktop 1280; mobile 412 for royalty-gate + bridge-fraud;
 * after-run result shots with wallet D for those two.
 */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const BASE = process.env.QVITRN_BASE || "https://qvitrn.vercel.app";
const OUT = process.env.SHOT_OUT || "/workspace/qvitrn/docs/qvitrn/screenshots";
mkdirSync(OUT, { recursive: true });

const pages = [
  { slug: "desk", path: "/" },
  { slug: "stamp", path: "/stamp" },
  { slug: "batch", path: "/batch" },
  { slug: "rollup", path: "/rollup" },
  { slug: "job", path: "/job" },
  { slug: "relay", path: "/relay" },
  { slug: "escrow", path: "/escrow" },
  { slug: "tescrow", path: "/tescrow" },
  { slug: "tthreshold", path: "/tthreshold" },
  { slug: "ladder", path: "/ladder" },
  { slug: "custody", path: "/custody" },
  { slug: "migrate", path: "/migrate" },
  { slug: "guard", path: "/guard" },
  { slug: "jobbatch", path: "/jobbatch" },
  { slug: "attest", path: "/attest" },
  { slug: "auction2", path: "/auction2" },
  { slug: "bridge-fraud", path: "/bridge-fraud" },
  { slug: "royalty-gate", path: "/royalty-gate" },
  { slug: "stages", path: "/stages" },
  { slug: "fault", path: "/fault" },
  { slug: "check", path: "/check" },
  { slug: "consume", path: "/consume" },
  { slug: "offer", path: "/offer" },
  { slug: "readiness", path: "/ready" },
  { slug: "papers", path: "/papers" },
];

const failures = [];
const ok = [];

async function shot(page, file, label) {
  const dest = join(OUT, file);
  await page.screenshot({ path: dest, fullPage: true });
  ok.push({ file, label, path: dest });
  console.log("OK", file);
}

async function goto(page, path) {
  const url = BASE + path;
  const res = await page.goto(url, { waitUntil: "networkidle", timeout: 90000 });
  await page.waitForTimeout(800);
  return res;
}

async function selectWalletD(page) {
  const sel = page.locator("select").first();
  await sel.waitFor({ timeout: 15000 });
  // Prefer value agentUserD
  const options = await sel.locator("option").allTextContents();
  const hasD = (await sel.locator('option[value="agentUserD"]').count()) > 0;
  if (hasD) {
    await sel.selectOption("agentUserD");
  } else {
    // fallback: option whose text contains agentUserD
    const idx = options.findIndex((t) => /agentUserD/i.test(t));
    if (idx >= 0) await sel.selectOption({ index: idx });
  }
  await page.waitForTimeout(200);
}

async function runRoyalty(page) {
  await selectWalletD(page);
  const cpBtn = page.getByRole("button", { name: /1\.\s*Checkpoint/i });
  await cpBtn.click();
  // wait for pay enabled or live results
  await page.waitForFunction(() => {
    const buttons = [...document.querySelectorAll("button")];
    const pay = buttons.find((b) => /2\.\s*Pay royalty/i.test(b.textContent || ""));
    return pay && !pay.disabled;
  }, { timeout: 120000 });
  await page.waitForTimeout(500);
  const payBtn = page.getByRole("button", { name: /2\.\s*Pay royalty/i });
  await payBtn.click();
  await page.waitForFunction(() => {
    return /pay seq|Live results|transfer/i.test(document.body.innerText);
  }, { timeout: 120000 });
  await page.waitForTimeout(800);
}

async function runBridge(page) {
  await selectWalletD(page);
  const claimBtn = page.getByRole("button", { name: /1\.\s*Claim/i });
  await claimBtn.click();
  await page.waitForFunction(() => {
    const buttons = [...document.querySelectorAll("button")];
    const ch = buttons.find((b) => /2\.\s*Challenge/i.test(b.textContent || ""));
    return ch && !ch.disabled;
  }, { timeout: 120000 });
  await page.waitForTimeout(500);
  const chBtn = page.getByRole("button", { name: /2\.\s*Challenge/i });
  await chBtn.click();
  await page.waitForFunction(() => {
    return /resolve seq|Live results|Payout|claimHash/i.test(document.body.innerText);
  }, { timeout: 120000 });
  await page.waitForTimeout(800);
}

const browser = await chromium.launch({ headless: true });
const desktop = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
});
const deskPage = await desktop.newPage();

for (const p of pages) {
  try {
    const res = await goto(deskPage, p.path);
    if (!res || res.status() >= 400) {
      failures.push({ slug: p.slug, path: p.path, reason: `HTTP ${res?.status()}` });
      console.error("FAIL", p.slug, res?.status());
      continue;
    }
    // open mobile nav briefly? keep closed for clean desktop shot with sidebar visible at lg
    await shot(deskPage, `${p.slug}.png`, `desktop ${p.path}`);
  } catch (err) {
    failures.push({ slug: p.slug, path: p.path, reason: String(err).slice(0, 280) });
    console.error("FAIL", p.slug, err);
  }
}

// Mobile shots
const mobile = await browser.newContext({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
const mobPage = await mobile.newPage();
for (const slug of ["royalty-gate", "bridge-fraud"]) {
  try {
    await goto(mobPage, `/${slug}`);
    // open hamburger so sidebar context is visible? User asked full-page of the page — show content
    await shot(mobPage, `${slug}-mobile.png`, `mobile 412 /${slug}`);
  } catch (err) {
    failures.push({ slug: `${slug}-mobile`, path: `/${slug}`, reason: String(err).slice(0, 280) });
  }
}
await mobile.close();

// After-run result shots (desktop) with wallet D
for (const [slug, runner] of [
  ["royalty-gate", runRoyalty],
  ["bridge-fraud", runBridge],
]) {
  try {
    await goto(deskPage, `/${slug}`);
    await runner(deskPage);
    await shot(deskPage, `${slug}-result.png`, `after-run wallet D /${slug}`);
  } catch (err) {
    failures.push({ slug: `${slug}-result`, path: `/${slug}`, reason: String(err).slice(0, 280) });
    console.error("FAIL result", slug, err);
    // still try to capture whatever is on screen
    try {
      await shot(deskPage, `${slug}-result.png`, `partial after-run /${slug}`);
    } catch {}
  }
}

await desktop.close();
await browser.close();

const report = { base: BASE, out: OUT, ok, failures, at: new Date().toISOString() };
writeFileSync(join(OUT, "_capture-report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ok: ok.length, failures: failures.length, failuresDetail: failures }, null, 2));
if (failures.length) process.exitCode = 2;
