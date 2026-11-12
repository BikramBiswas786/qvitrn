/**
 * One product line at a time, against the live desk.
 * A paid or anchoring step is a fail unless a Hedera transaction id comes back
 * and the mirror confirms it. Read-only steps are labeled, not counted as chain writes.
 *
 *   node scripts/e2e/product-tx.mjs https://qvitrn.vercel.app [line]
 * line: integrity | custody | attest | jobs | economic | modules | vault | all
 *
 * Keys stay in /workspace/secrets. Nothing here is mainnet.
 */
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { attach, makeSigner } from "./provider.mjs";

const require = createRequire(new URL("../../package.json", import.meta.url));
const { chromium } = require("playwright");
const { Wallet } = require("ethers");

const base = (process.argv[2] ?? "https://qvitrn.vercel.app").replace(/\/$/, "");
const only = process.argv[3] ?? "all";
const outDir = "/workspace/artifacts/product-tx";
mkdirSync(outDir, { recursive: true });
mkdirSync("/workspace/secrets", { recursive: true });

const LINES = {
  integrity: {
    pages: [
      ["/stamp", "stamp", "anchor"],
      ["/batch", "batch", "anchor"],
      ["/check", "check", "read"],
    ],
    seal: true,
  },
  custody: {
    pages: [
      ["/custody", "custody", "anchor"],
      ["/escrow", "escrow", "anchor"],
      ["/tescrow", "tescrow", "anchor"],
      ["/tthreshold", "tthreshold", "anchor"],
      ["/guard", "guard", "anchor"],
      ["/migrate", "migrate", "anchor"],
    ],
  },
  attest: {
    pages: [
      ["/attest", "attest", "anchor"],
      ["/bridge-fraud", "bridge", "anchor"],
      ["/relay", "relay", "anchor"],
    ],
  },
  jobs: {
    pages: [
      ["/job", "job", "anchor"],
      ["/jobbatch", "jobbatch", "anchor"],
    ],
  },
  economic: {
    pages: [
      ["/auction2", "auction2", "anchor"],
      ["/ladder", "ladder", "anchor"],
      ["/royalty-gate", "royalty", "anchor"],
      ["/offer", "offer", "read"],
    ],
  },
  modules: {
    pages: [
      ["/segwit", "witness", "anchor"],
      ["/rollup", "rollup", "anchor"],
      ["/consume", "consume", "anchor"],
      ["/fault", "fault", "read"],
      ["/cage", "cage", "read"],
    ],
  },
};

const secretFile = "/workspace/secrets/product-tx-keys.json";
const store = existsSync(secretFile) ? JSON.parse(readFileSync(secretFile, "utf8")) : {};
const reuseAddress = (process.argv[4] ?? "").toLowerCase();
const fresh = (() => {
  if (!reuseAddress) return Wallet.createRandom();
  const hit = Object.values(store).find((row) => String(row.address ?? "").toLowerCase() === reuseAddress);
  if (!hit?.privateKey) throw new Error(`No saved key for ${reuseAddress}`);
  return new Wallet(hit.privateKey);
})();
if (!reuseAddress) {
  store[`${only}-${Date.now()}`] = { address: fresh.address, privateKey: fresh.privateKey };
  writeFileSync(secretFile, JSON.stringify(store, null, 2), { mode: 0o600 });
}

const t0 = Date.now();
const log = [];
const note = (s) => {
  const line = `${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`;
  log.push(line);
  console.log(line);
};

async function mirrorOk(url) {
  for (let i = 0; i < 6; i++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (res?.ok) {
      const body = await res.json().catch(() => ({}));
      const txs = body.transactions ?? body.messages ?? null;
      const status = txs?.[0]?.result ?? txs?.[0]?.name ?? body.result ?? "ok";
      return { ok: true, status: String(status), url };
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  return { ok: false, status: "mirror-miss", url };
}

function txUrls(hrefs) {
  const urls = [];
  for (const href of hrefs) {
    if (href.includes("mirrornode.hedera.com/api/v1/transactions/")) urls.push(href);
    const m = href.match(/hashscan\.io\/testnet\/transaction\/(0x[0-9a-fA-F]{64})/);
    if (m) urls.push(`https://testnet.mirrornode.hedera.com/api/v1/contracts/results/${m[1]}`);
    const topic = href.match(/mirrornode\.hedera\.com\/api\/v1\/topics\/(0\.0\.\d+)\/messages\/(\d+)/);
    if (topic) urls.push(href);
  }
  return [...new Set(urls)];
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await attach(context, makeSigner(fresh.privateKey));
const page = await context.newPage();
page.setDefaultTimeout(90_000);
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(`${page.url()} ${String(e).slice(0, 240)}`));

async function connectAndSetup() {
  await page.goto(`${base}/start`, { waitUntil: "networkidle", timeout: 120_000 });
  await page.getByRole("button", { name: /Connect MetaMask/ }).first().click();
  const appeared = await page.getByTestId("wallet-line").first().waitFor({ timeout: 60_000 }).then(() => true).catch(() => false);
  if (!appeared) {
    const body = ((await page.locator("body").innerText()) ?? "").replace(/\s+/g, " ").slice(0, 500);
    await page.screenshot({ path: `${outDir}/00-connect-fail.png` });
    note(`connect failed ${body}`);
    return { evm: "", accountId: "", line: body, links: [], confirmed: [] };
  }
  const evm = ((await page.getByTestId("wallet-line").first().textContent()) ?? "").match(/0x[0-9a-f]{40}/)?.[0] ?? "";
  note(`connected ${evm}`);
  const already = await page
    .waitForFunction(() => /account 0\.0\.\d+/.test(document.querySelector('[data-testid="wallet-line"]')?.textContent ?? ""), null, { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  if (!already) {
    await page.getByRole("button", { name: /Set up this wallet/ }).first().click();
    await page.waitForFunction(
      () => /account 0\.0\.\d+/.test(document.querySelector('[data-testid="wallet-line"]')?.textContent ?? ""),
      null,
      { timeout: 240_000 },
    );
  }
  const line = ((await page.getByTestId("wallet-line").first().textContent()) ?? "").replace(/\s+/g, " ");
  const accountId = line.match(/account (0\.0\.\d+)/)?.[1] ?? "";
  const links = await page.locator("a[href*='hashscan'], a[href*='mirrornode']").evaluateAll((as) => as.map((a) => a.href));
  note(`setup ${accountId} ${line.slice(0, 180)}`);
  await page.screenshot({ path: `${outDir}/00-setup.png` });
  const confirmed = [];
  for (const url of txUrls(links)) {
    const hit = await mirrorOk(url);
    confirmed.push(hit);
    note(`setup mirror ${hit.ok} ${hit.status} ${url}`);
  }
  return { evm, accountId, line, links, confirmed };
}

async function runRecipe(path, id, kind) {
  await page.goto(`${base}${path}`, { waitUntil: "networkidle", timeout: 120_000 });
  const panel = page.locator("[data-quick-run]").first();
  const seen = await page
    .waitForFunction(
      () => /account 0\.0\.\d+/.test(document.querySelector('[data-quick-run] [data-testid="wallet-line"]')?.textContent ?? ""),
      null,
      { timeout: 25_000 },
    )
    .then(() => true)
    .catch(() => false);
  if (!seen) {
    await panel.getByRole("button", { name: /Connect MetaMask|Reconnect MetaMask/ }).first().click().catch(() => {});
    await page.waitForFunction(
      () => /account 0\.0\.\d+/.test(document.querySelector('[data-quick-run] [data-testid="wallet-line"]')?.textContent ?? ""),
      null,
      { timeout: 40_000 },
    );
  }
  const li = panel.locator(`[data-recipe="${id}"]`).first();
  const started = Date.now();
  await li.getByRole("button", { name: /^(Run|Retry|Run again)$/ }).click();
  await page.waitForFunction(
    (rid) => {
      const s = document.querySelector(`[data-recipe="${rid}"]`)?.getAttribute("data-state");
      return s === "ok" || s === "fail";
    },
    id,
    { timeout: 300_000 },
  );
  const state = await li.getAttribute("data-state");
  const text = ((await li.innerText()) ?? "").replace(/\s+/g, " ").slice(0, 700);
  const links = await li.locator("a").evaluateAll((as) => as.map((a) => a.href).filter((h) => h.includes("hashscan.io") || h.includes("mirrornode.hedera.com")));
  const urls = txUrls(links);
  const confirmed = [];
  if (kind === "anchor") {
    for (const url of urls) confirmed.push(await mirrorOk(url));
  }
  const chain = confirmed.some((c) => c.ok);
  const error = state !== "ok" ? text : kind === "anchor" && !chain ? "no confirmed chain transaction" : "";
  await li.screenshot({ path: `${outDir}/${id}.png` }).catch(() => {});
  const row = { path, id, kind, state, ms: Date.now() - started, text, links, confirmed, chain, error };
  note(`${id} ${state} chain=${chain} ${error} ${text.slice(0, 160)}`);
  return row;
}

async function runSeal(accountId) {
  await page.goto(`${base}/seal`, { waitUntil: "networkidle", timeout: 120_000 });
  const ready = await page
    .waitForFunction(() => /account 0\.0\.\d+/.test(document.querySelector('[data-testid="wallet-line"]')?.textContent ?? ""), null, { timeout: 25_000 })
    .then(() => true)
    .catch(() => false);
  if (!ready) {
    await page.getByRole("button", { name: /Connect MetaMask|Reconnect MetaMask/ }).first().click();
    await page.waitForFunction(() => /account 0\.0\.\d+/.test(document.querySelector('[data-testid="wallet-line"]')?.textContent ?? ""), null, { timeout: 40_000 });
  }
  await page.setInputFiles("[data-testid=seal-files]", {
    name: "clause.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(`Integrity clause for ${accountId} at ${new Date().toISOString()}\n`),
  });
  await page.getByTestId("seal-leaves").waitFor({ timeout: 60_000 });
  await page.getByTestId("seal-run").click();
  await page.waitForFunction(() => document.querySelector("[data-testid=seal-result], [data-testid=seal-error]"), null, { timeout: 180_000 });
  const err = await page.getByTestId("seal-error").innerText().catch(() => "");
  const result = await page.getByTestId("seal-result").innerText().catch(() => "");
  const seq = (await page.getByTestId("seal-result").getAttribute("data-seq").catch(() => "")) ?? "";
  const links = await page.locator("[data-testid=seal-result] a, [data-testid=seal-result] ~ ul a").evaluateAll((as) => as.map((a) => a.href)).catch(() => []);
  const urls = txUrls(links);
  const confirmed = [];
  for (const url of urls) confirmed.push(await mirrorOk(url));
  const chain = confirmed.some((c) => c.ok);
  await page.screenshot({ path: `${outDir}/seal.png` });
  const row = { path: "/seal", id: "seal", kind: "anchor", state: err ? "fail" : seq ? "ok" : "fail", text: (err || result).replace(/\s+/g, " ").slice(0, 700), seq, links, confirmed, chain, error: err || (chain ? "" : "no confirmed chain transaction") };
  note(`seal ${row.state} seq=${seq} chain=${chain} ${row.error}`);
  if (seq && !err) {
    await page.goto(`${base}/verify?seq=${seq}`, { waitUntil: "networkidle", timeout: 90_000 });
    await page.getByTestId("verify-run").click();
    await page.waitForFunction(() => {
      const v = document.querySelector("[data-testid=verify-report]")?.getAttribute("data-result");
      return v && v !== "running";
    }, null, { timeout: 120_000 });
    const verdict = await page.getByTestId("verify-report").getAttribute("data-result");
    row.verify = verdict;
    note(`verify ${verdict}`);
    await page.screenshot({ path: `${outDir}/verify.png` });
  }
  return row;
}

async function runVault() {
  await page.goto(`${base}/vault`, { waitUntil: "networkidle", timeout: 120_000 });
  const ready = await page
    .waitForFunction(() => /account 0\.0\.\d+/.test(document.querySelector('[data-testid="wallet-line"]')?.textContent ?? ""), null, { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  if (!ready) {
    await page.getByRole("button", { name: /Connect MetaMask|Reconnect MetaMask/ }).first().click().catch(() => {});
    await page.waitForFunction(() => /account 0\.0\.\d+/.test(document.querySelector('[data-testid="wallet-line"]')?.textContent ?? ""), null, { timeout: 40_000 }).catch(() => {});
  }
  const line = ((await page.getByTestId("wallet-line").first().textContent()) ?? "").replace(/\s+/g, " ");
  let hbar = Number(line.match(/([\d.]+) ℏ/)?.[1] ?? "0");
  if (hbar < 1.2) {
    await page.getByRole("button", { name: "refresh" }).first().click().catch(() => {});
    await page.waitForTimeout(1500).catch(() => {});
    const again = ((await page.getByTestId("wallet-line").first().textContent()) ?? "").replace(/\s+/g, " ");
    hbar = Number(again.match(/([\d.]+) ℏ/)?.[1] ?? hbar);
  }
  await page.getByTestId("vault-keygen").click();
  await page.getByTestId("vault-fingerprint").waitFor({ timeout: 180_000 });
  await page.setInputFiles("[data-testid=vault-file]", {
    name: "clause.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("A short clause. The plaintext stays in this browser.\n"),
  });
  await page.getByTestId("vault-seal").click();
  await page.getByTestId("vault-invoice").waitFor({ timeout: 180_000 });
  const invoice = ((await page.getByTestId("vault-invoice").innerText()) ?? "").replace(/\s+/g, " ");
  note(`vault local seal hbar=${hbar} ${invoice.slice(0, 180)}`);
  const row = { path: "/vault", id: "vault-local", kind: "local", state: invoice.includes("0") ? "ok" : "fail", text: invoice, hbar, chain: false, error: "" };
  await page.getByTestId("vault-predicate-label").fill("Exhibit A");
  await page.getByTestId("vault-predicate").click();
  await page.waitForFunction(() => {
    const result = (document.querySelector("[data-testid=vault-predicate-result]")?.textContent ?? "").trim();
    const err = (document.querySelector("[data-testid=vault-error]")?.textContent ?? "").trim();
    return result.length > 0 || err.length > 0;
  }, null, { timeout: 180_000 });
  const predText = ((await page.getByTestId("vault-predicate-result").innerText().catch(() => "")) ?? "").replace(/\s+/g, " ");
  const predErr = ((await page.getByTestId("vault-error").innerText().catch(() => "")) ?? "").replace(/\s+/g, " ");
  const predSeq = predText.match(/#(\d+)/)?.[1] ?? "";
  row.predicate = predText || predErr;
  if (!predSeq) {
    row.state = "fail";
    row.error = predErr || "The public statement was not anchored.";
  } else {
    const hit = await mirrorOk(`https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/${predSeq}`);
    row.predicateChain = hit.ok;
    if (!hit.ok) {
      row.state = "fail";
      row.error = `Predicate sequence ${predSeq} was not on the mirror.`;
    }
  }
  note(`vault predicate seq=${predSeq || "none"} ${row.error || predText.slice(0, 140)}`);
  if (hbar < 1.2) {
    const short = ((await page.getByTestId("vault-short").innerText().catch(() => "")) ?? "").replace(/\s+/g, " ");
    const disabled = await page.getByTestId("vault-store").isDisabled().catch(() => false);
    const held = Boolean(short) && disabled;
    row.store = held ? "guard" : "open";
    if (!held) {
      row.state = "fail";
      row.error = [row.error, `Store stayed available at ${hbar} HBAR. Under 1.2 HBAR the button must stay off and say why. Set up sends 0.5 HBAR.`].filter(Boolean).join(" ");
    }
    note(held && !row.error ? `vault guard held at ${hbar} HBAR` : row.error || `vault guard held at ${hbar} HBAR`);
  } else {
    await page.getByTestId("vault-store").click();
    await page.waitForFunction(() => {
      const err = (document.querySelector("[data-testid=vault-error]")?.textContent ?? "").trim();
      const stored = (document.querySelector("[data-testid=vault-stored]")?.textContent ?? "").trim();
      return err.length > 0 || /0\.0\.\d+/.test(stored);
    }, null, { timeout: 420_000 });
    const stored = ((await page.getByTestId("vault-stored").innerText().catch(() => "")) ?? "").replace(/\s+/g, " ");
    const err = ((await page.getByTestId("vault-error").innerText().catch(() => "")) ?? "").replace(/\s+/g, " ");
    const links = await page.locator("a").evaluateAll((as) => as.map((a) => a.href).filter((h) => /hashscan\.io\/testnet\/(file|transaction|topic)/.test(h) || h.includes("mirrornode")));
    const confirmed = [];
    const fileId = (stored.match(/0\.0\.\d+/) ?? [])[0] ?? "";
    if (fileId) {
      const rest = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/files/${fileId}`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
      row.mirrorFileRest = rest?.status ?? 0;
    }
    const urls = txUrls(links);
    for (const url of urls) confirmed.push(await mirrorOk(url));
    row.store = stored || err;
    row.links = links;
    row.confirmed = confirmed;
    row.chain = confirmed.some((c) => c.ok) && /0\.0\.\d+/.test(stored);
    row.state = row.chain ? "ok" : "fail";
    row.error = row.chain ? "" : err || "store did not return a mirror-confirmed file";
    note(`vault store chain=${row.chain} ${stored || err}`);
  }
  await page.screenshot({ path: `${outDir}/vault.png` });
  return row;
}

const setup = await connectAndSetup();
if (!setup.accountId) {
  writeFileSync(`${outDir}/report.json`, JSON.stringify({ ok: false, setup, log, pageErrors }, null, 2));
  await browser.close();
  process.exit(1);
}
if (!setup.confirmed.some((c) => c.ok)) {
  note("setup produced no confirmed transaction");
}

const chosen = only === "all" ? [...Object.keys(LINES), "vault"] : [only];
const reports = {};
for (const name of chosen) {
  if (name === "vault") {
    const row = await runVault();
    const vaultPass = (row.chain === true || row.store === "guard") && !row.error && row.state === "ok";
    reports.vault = { steps: [row], pass: vaultPass, localSeal: row.state === "ok", fails: vaultPass ? [] : [{ id: "vault", error: row.error || "vault did not pass" }] };
    writeFileSync(`${outDir}/vault.json`, JSON.stringify(reports.vault, null, 2));
    continue;
  }
  const spec = LINES[name];
  if (!spec) {
    note(`unknown line ${name}`);
    continue;
  }
  const steps = [];
  for (const [path, id, kind] of spec.pages) {
    steps.push(await runRecipe(path, id, kind));
  }
  if (spec.seal) steps.push(await runSeal(setup.accountId));
  const bad = steps.filter((s) => s.error);
  reports[name] = { steps, pass: bad.length === 0, fails: bad.map((s) => ({ id: s.id, error: s.error })) };
  writeFileSync(`${outDir}/${name}.json`, JSON.stringify(reports[name], null, 2));
  note(`${name} ${reports[name].pass ? "PASS" : "FAIL"} ${bad.map((s) => s.id).join(",")}`);
}

const summary = {
  base,
  only,
  accountId: setup.accountId,
  evm: setup.evm,
  setupConfirmed: setup.confirmed.filter((c) => c.ok).map((c) => c.url),
  lines: Object.fromEntries(Object.entries(reports).map(([k, v]) => [k, { pass: v.pass, fails: v.fails ?? [], localSeal: v.localSeal }])),
  pageErrors,
  at: new Date().toISOString(),
  log,
};
writeFileSync(`${outDir}/report.json`, JSON.stringify(summary, null, 2));
await browser.close();
const failed = Object.entries(reports).filter(([, v]) => !v.pass).map(([k]) => k);
note(`done failed=${failed.join(",") || "none"}`);
if (failed.length) process.exit(1);
