/**
 * User-side E2E for /seal and /verify on the live site: a brand-new wallet (injected EIP-1193
 * provider standing in for MetaMask) sets up, seals a batch of files, then verifies it in the
 * browser from the mirror; an edited file must fail. Writes evidence JSON and screenshots.
 *   BASE=https://qvitrn.vercel.app OUT=/workspace/e2e/seal node scripts/e2e/seal-user.mjs
 */
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { attach, makeSigner } from "./provider.mjs";
import { deskHeader } from "./onboard-client.mjs";

const require = createRequire(new URL("../../package.json", import.meta.url));
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "https://qvitrn.vercel.app";
const OUT = process.env.OUT ?? "/workspace/e2e/seal";
mkdirSync(OUT, { recursive: true });
const keyFile = "/workspace/secrets/e2e-fresh-keys.json";
const pk = "0x" + randomBytes(32).toString("hex");
const signer = makeSigner(pk);
const store = existsSync(keyFile) ? JSON.parse(readFileSync(keyFile, "utf8")) : {};
store[`seal-${Date.now()}`] = { address: signer.wallet.address.toLowerCase(), privateKey: pk };
writeFileSync(keyFile, JSON.stringify(store, null, 2), { mode: 0o600 });

// files: a 300 KB binary, three text files, one more binary
const files = [];
const fdir = join(OUT, "files");
mkdirSync(fdir, { recursive: true });
const mk = (name, bytes) => {
  writeFileSync(join(fdir, name), bytes);
  files.push(join(fdir, name));
};
mk("report.pdf.bin", randomBytes(300_000));
mk("minutes.txt", `Board minutes ${new Date().toISOString()}\n`);
mk("model-output.json", JSON.stringify({ run: Date.now(), output: "sealed with seal@1" }));
mk("notes.md", "# Notes\nfull-file coverage\n");
mk("scan.bin", randomBytes(4096));
const edited = Buffer.from(readFileSync(files[1]));
edited[0] ^= 1;
writeFileSync(join(fdir, "minutes-edited.txt"), edited);

const ev = { base: BASE, wallet: signer.wallet.address.toLowerCase(), started: new Date().toISOString(), steps: [], api: [] };
const t0 = Date.now();
const log = (s) => {
  ev.steps.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`);
  console.log(ev.steps.at(-1));
};
const browser = await chromium.launch();
const ctx = await browser.newContext({ acceptDownloads: true });
await attach(ctx, signer);
const desk = deskHeader();
await ctx.route("**/api/onboard**", (route) => route.continue({ headers: { ...route.request().headers(), ...desk } }));
const page = await ctx.newPage();
let sealResponse = null;
page.on("request", (r) => {
  if (/\/api\/(seal|onboard)/.test(r.url())) log(`request ${r.method()} ${r.url().replace(BASE, "")}`);
});
page.on("response", async (r) => {
  if (!/\/api\/(seal|onboard)/.test(r.url())) return;
  const body = await r.text().catch(() => "");
  let op = "";
  try {
    op = JSON.parse(r.request().postData() ?? "{}").op ?? "GET";
  } catch {
    op = "";
  }
  ev.api.push({ status: r.status(), url: r.url().replace(BASE, ""), op, body: body.slice(0, 400) });
  if (/\/api\/seal/.test(r.url()) && op === "seal") {
    sealResponse = JSON.parse(body);
    log(`api/seal answered http ${r.status()} step ${sealResponse.step ?? "done"} timing ${JSON.stringify(sealResponse.timing ?? null)}`);
  }
});

await page.goto(`${BASE}/seal`, { waitUntil: "networkidle" });
log("opened /seal");
await page.locator("main button", { hasText: /Connect MetaMask/ }).click();
await page.waitForTimeout(3000);
log("connected: " + (await page.locator("[data-testid=wallet-line]").innerText().catch(() => "?")).slice(0, 120));
const setupBtn = page.locator("main button", { hasText: /Set up this wallet/ });
if (await setupBtn.isVisible().catch(() => false)) {
  await setupBtn.click();
  log("pressed Set up");
  await page.waitForFunction(() => /account .* QVUSD credit/.test(document.querySelector("[data-testid=wallet-line]")?.textContent ?? ""), null, { timeout: 180_000 });
}
log("ready: " + (await page.locator("[data-testid=wallet-line]").innerText()).slice(0, 160));
await page.screenshot({ path: join(OUT, "1-seal-wallet.png"), fullPage: true });
await page.locator("[data-testid=seal-files]").setInputFiles(files);
await page.waitForSelector("[data-testid=seal-leaves] li >> nth=4", { timeout: 60_000 });
log(`picked ${files.length} files; leaves computed in the browser`);
await page.waitForFunction(() => !document.querySelector("[data-testid=seal-run]")?.hasAttribute("disabled"), null, { timeout: 60_000 });
await page.locator("[data-testid=seal-run]").click();
log("pressed Seal");
const pressedAt = Date.now();
const stepWatch = setInterval(async () => {
  const t = await page.locator("main p", { hasText: /^… / }).first().innerText({ timeout: 300 }).catch(() => "");
  if (t && t !== stepWatch.last) log("step: " + t.slice(0, 120));
  stepWatch.last = t;
}, 500);
await page.waitForSelector("[data-testid=seal-result], [data-testid=seal-error]", { timeout: 240_000 });
clearInterval(stepWatch);
log("result or error shown on the page");
ev.sealSeconds = Number(((Date.now() - pressedAt) / 1000).toFixed(1));
await page.screenshot({ path: join(OUT, "2-seal-result.png"), fullPage: true });
const err = await page.locator("[data-testid=seal-error]").innerText().catch(() => "");
if (err) {
  log("SEAL ERROR " + err);
  ev.ok = false;
  writeFileSync(join(OUT, "evidence.json"), JSON.stringify(ev, null, 2));
  await browser.close();
  process.exit(1);
}
const seq = await page.locator("[data-testid=seal-result]").getAttribute("data-seq");
ev.seal = sealResponse && { sequence: sealResponse.sequence, transactionId: sealResponse.transactionId, root: sealResponse.root, n: sealResponse.n, bytes: sealResponse.bytes, alg: sealResponse.alg, material: sealResponse.material, announcement: sealResponse.announcement, payment: sealResponse.payment, commitment: sealResponse.commitment, messages: sealResponse.messages, timing: sealResponse.timing };
log(`sealed at main #${seq}: ${(await page.locator("[data-testid=seal-result] p").first().innerText()).slice(0, 200)}`);
const proofFiles = (sealResponse?.proofs ?? []).map((p, i) => {
  const f = join(OUT, `proof-${i}.json`);
  writeFileSync(f, JSON.stringify(p));
  return f;
});
writeFileSync(join(OUT, "files.json"), JSON.stringify(files));

// /verify in the browser: list every host the page contacts while verifying
await page.locator("[data-testid=seal-verify-link]").click();
await page.waitForURL(/\/verify/);
await page.waitForTimeout(1500);
const hosts = new Set();
const onReq = (r) => hosts.add(new URL(r.url()).host);
async function verifyRun(label, filePaths, proofs) {
  await page.reload({ waitUntil: "networkidle" });
  await page.locator("[data-testid=verify-files]").setInputFiles(filePaths);
  if (proofs?.length) await page.locator("[data-testid=verify-proofs]").setInputFiles(proofs);
  hosts.clear();
  page.on("request", onReq);
  await page.locator("[data-testid=verify-run]").click();
  await page.waitForFunction(() => {
    const r = document.querySelector("[data-testid=verify-report]")?.getAttribute("data-result");
    return r && r !== "running";
  }, null, { timeout: 120_000 });
  page.off("request", onReq);
  const result = await page.locator("[data-testid=verify-report]").getAttribute("data-result");
  const text = await page.locator("[data-testid=verify-report]").innerText();
  log(`/verify ${label}: ${result}; hosts during check: ${[...hosts].join(", ")}`);
  return { label, result, hostsDuringCheck: [...hosts], text: text.slice(0, 1800) };
}
ev.verify = [];
ev.verify.push(await verifyRun("all files + all proofs", files, proofFiles));
await page.screenshot({ path: join(OUT, "3-verify-pass.png"), fullPage: true });
ev.verify.push(await verifyRun("edited minutes.txt", [join(fdir, "minutes-edited.txt")], []));
await page.screenshot({ path: join(OUT, "4-verify-edited-fail.png"), fullPage: true });
// tools/verify.mjs, mirror only, two inputs
let cli = "";
let cliExit = 0;
try {
  cli = execFileSync("node", [new URL("../../tools/verify.mjs", import.meta.url).pathname, "https://testnet.mirrornode.hedera.com", String(seq)], { encoding: "utf8" });
} catch (e) {
  cli = String(e.stdout ?? "") + String(e.stderr ?? "");
  cliExit = e.status ?? 2;
}
writeFileSync(join(OUT, `verify-mjs-${seq}.txt`), `$ node tools/verify.mjs https://testnet.mirrornode.hedera.com ${seq}\n${cli}exit code: ${cliExit}\n`);
ev.verifyMjs = { exit: cliExit, last: cli.trim().split("\n").at(-1) };
log(`tools/verify.mjs ${seq}: exit ${cliExit}, ${ev.verifyMjs.last}`);
ev.ok = ev.verify[0].result === "PASS" && ev.verify[1].result === "FILE_FAIL" && /FILE_NOT_IN_BATCH/.test(ev.verify[1].text) && cliExit === 0;
ev.finished = new Date().toISOString();
writeFileSync(join(OUT, "evidence.json"), JSON.stringify(ev, null, 2));
console.log("RESULT", ev.ok ? "PASS" : "FAIL", "seq", seq);
await browser.close();
process.exit(ev.ok ? 0 : 1);
