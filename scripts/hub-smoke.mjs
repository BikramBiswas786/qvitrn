#!/usr/bin/env node
/**
 * Live check of the hub against a running server (vite preview or a deployment). Not part of
 * `npm test` because it needs a server and a browser:
 *   BASE=http://127.0.0.1:4173 CHROME=/usr/bin/google-chrome node scripts/hub-smoke.mjs
 * Reads only. It never clicks a write button.
 */
import { chromium } from "playwright";

const base = process.env.BASE || "http://127.0.0.1:4173";
const BANNED = [/post-quantum timestamp/i, /trusted timestamp/i, /qualified timestamp/i, /legal proof/i, /proves when it was created/i, /gap in the market/i, /prove i had it first/i, /second Datasite/i, /with or without this site/i, /even with this site offline/i, /provesHardware/, /qrng\s*=\s*false/, /Live on Hedera testnet/i, /Start free/, /Person [123]/];
const pages = ["/", "/hub", "/hub/pki", "/hub/room", "/hub/counsel", "/hub/evidence", "/hub/nothing-here", "/start"];
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, headless: true, args: ["--no-sandbox"] });
const ctx = await browser.newContext();
await ctx.route("**/_serverFn/**", (route) => (route.request().method() === "GET" ? route.continue() : route.abort()));
const out = [];
let failed = false;
for (const path of pages) {
  const page = await ctx.newPage();
  const res = await page.goto(base + path, { waitUntil: "networkidle" });
  const text = await page.locator("body").innerText();
  const banned = BANNED.filter((re) => re.test(text)).map(String);
  const row = { path, status: res?.status(), banned, h1: (await page.locator("h1").first().textContent())?.trim(), paused: await page.getByTestId("write-paused").innerText().catch(() => "") };
  if (path === "/hub/nothing-here") {
    if (row.status !== 404) failed = true;
  } else if (row.status !== 200) failed = true;
  if (banned.length) failed = true;
  out.push(row);
  await page.close();
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
process.exit(failed ? 1 : 0);
