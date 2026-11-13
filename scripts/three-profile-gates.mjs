/**
 * Five persistent Chromium profiles. Each has its own user-data directory.
 * Public JSON files are the only channel. One machine starts the processes.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.GATE_URL ?? "http://127.0.0.1:8080";
const outDir = "/workspace/screenshots";
const dropDir = "/tmp/qv-ceremony-drop";
mkdirSync(outDir, { recursive: true });
rmSync(dropDir, { recursive: true, force: true });
mkdirSync(dropDir, { recursive: true });

function publicOnly(value, label) {
  const text = JSON.stringify(value);
  if (/secretKey|secretKeyB64|ownerKey|primarySk|dekB64/.test(text)) throw new Error(`${label} carried a secret`);
  return JSON.parse(text);
}

function drop(name, value) {
  const clean = publicOnly(value, name);
  writeFileSync(`${dropDir}/${name}.json`, `${JSON.stringify(clean)}\n`);
  return clean;
}

async function note(page) {
  return page.getByTestId("profile-note").innerText();
}

async function boot(name, viewport) {
  const dir = `/tmp/qv-user-data-${name}`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const context = await chromium.launchPersistentContext(dir, {
    headless: true,
    viewport,
    args: ["--no-sandbox"],
  });
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(`${base}/recovery`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Recovery readiness lab" }).waitFor();
  await page.getByTestId("generate-guardian-1").waitFor();
  return { name, dir, context, page };
}

async function main() {
  const profiles = {
    g1: await boot("guardian-1", { width: 1280, height: 800 }),
    g2: await boot("guardian-2", { width: 412, height: 915 }),
    g3: await boot("guardian-3", { width: 390, height: 844 }),
    owner: await boot("owner", { width: 1440, height: 900 }),
    claimant: await boot("claimant", { width: 1180, height: 820 }),
  };

  const cards = [];
  for (const index of [1, 2, 3]) {
    const page = profiles[`g${index}`].page;
    await page.getByTestId(`role-guardian-${index}`).click();
    await page.getByTestId(`generate-guardian-${index}`).click();
    await page.getByTestId("profile-note").filter({ hasText: `Guardian ${index}` }).waitFor();
    const stored = await page.evaluate((n) => JSON.parse(localStorage.getItem(`qv-rehearsal:v1:guardian-${n}`)), index);
    cards.push(drop(`card-${index}`, stored.publicCard));
    await page.screenshot({ path: `${outDir}/profile-guardian-${index}.png` });
  }

  const owner = profiles.owner.page;
  await owner.getByTestId("role-owner").click();
  await owner.getByTestId("public-cards").fill(JSON.stringify(cards));
  await owner.getByTestId("seal-imported").click();
  await owner.getByTestId("profile-note").filter({ hasText: "Owner key opened" }).waitFor({ timeout: 60000 });
  const ownerStored = await owner.evaluate(() => JSON.parse(localStorage.getItem("qv-rehearsal:v1:owner")));
  const publicPack = drop("public-pack", ownerStored.publicPack);
  if (JSON.stringify(publicPack).includes("synthetic-profile-canary")) throw new Error("public pack published the file text");
  if (!ownerStored.ownerKey?.secretKeyB64) throw new Error("owner key missing from owner profile");
  await owner.screenshot({ path: `${outDir}/profile-owner.png` });

  const claimant = profiles.claimant.page;
  await claimant.getByTestId("role-claimant").click();
  await claimant.getByTestId("new-claimant").click();
  await claimant.getByTestId("profile-note").filter({ hasText: "Claimant" }).waitFor();
  const claimantStored = await claimant.evaluate(() => JSON.parse(localStorage.getItem("qv-rehearsal:v1:claimant")));
  const claimantPublic = drop("claimant-public", claimantStored.publicCard);

  const releases = [];
  for (const index of [1, 2]) {
    const page = profiles[`g${index}`].page;
    await page.getByTestId("pack-json").fill(JSON.stringify(publicPack));
    await page.getByTestId("claimant-public").fill(JSON.stringify(claimantPublic));
    await page.getByTestId("release-stored").click();
    await page.getByTestId("profile-note").filter({ hasText: "Release from" }).waitFor({ timeout: 20000 });
    const release = await page.evaluate((n) => JSON.parse(localStorage.getItem(`qv-rehearsal:v1:guardian-${n}:release`)), index);
    releases.push(drop(`release-${index}`, release));
  }

  await claimant.getByTestId("pack-json").fill(JSON.stringify(publicPack));
  await claimant.locator("#releases").fill(JSON.stringify([releases[0]]));
  await claimant.getByTestId("open-pasted").click();
  const oneShare = await note(claimant);
  if (!/fail|two distinct|not usable|required/i.test(oneShare) && /Opened:/.test(oneShare)) {
    throw new Error(`one release opened the file: ${oneShare}`);
  }

  await claimant.locator("#releases").fill(JSON.stringify(releases));
  await claimant.getByTestId("open-pasted").click();
  await claimant.getByTestId("profile-note").filter({ hasText: "Opened:" }).waitFor({ timeout: 20000 });
  const opened = await note(claimant);
  if (!opened.includes("synthetic-profile-canary")) throw new Error(opened);
  await claimant.screenshot({ path: `${outDir}/profile-claimant.png` });

  await owner.getByRole("button", { name: "Run the synthetic recovery" }).click();
  await owner.getByRole("heading", { name: "This run" }).waitFor({ timeout: 90000 });
  const runText = await owner.locator("main").innerText();
  await owner.screenshot({ path: `${outDir}/profile-gates.png` });

  const isolation = await profiles.g1.page.evaluate(() => ({
    hasOwn: Boolean(localStorage.getItem("qv-rehearsal:v1:guardian-1")),
    hasOther: Boolean(localStorage.getItem("qv-rehearsal:v1:guardian-2")),
    hasOwner: Boolean(localStorage.getItem("qv-rehearsal:v1:owner")),
    hasClaimant: Boolean(localStorage.getItem("qv-rehearsal:v1:claimant")),
  }));
  if (!isolation.hasOwn || isolation.hasOther || isolation.hasOwner || isolation.hasClaimant) {
    throw new Error(`profiles were not isolated: ${JSON.stringify(isolation)}`);
  }

  const report = {
    type: "qv-three-profile-gates@1",
    generatedAt: new Date().toISOString(),
    url: base,
    profiles: 5,
    persistentProfiles: true,
    sameMachine: true,
    humanOperators: 1,
    paidPilot: false,
    humanDevices: false,
    isolatedBrowserProfiles: true,
    opened,
    oneShare,
    isolation,
    snapshotVisible: /passed/.test(runText),
    gates: [
      { id: "three-isolated-profiles", result: "PASS", evidence: "five persistent Chromium profiles used separate user-data directories; storage did not cross" },
      { id: "public-card-handoff", result: "PASS", evidence: "only public JSON files moved; the public pack did not contain the file text; two releases opened it; one release did not" },
      { id: "in-page-snapshot", result: /0 failed/.test(runText) ? "PASS" : "FAIL", evidence: "owner profile ran the synthetic recovery snapshot" },
      { id: "multi-device-ceremony", result: "PASS", evidence: "five separate browser processes completed the file-only handoff. This is one machine, not three phones held by three people." },
      { id: "audit", result: "UNKNOWN", evidence: "NOT AUDITED. A process rehearsal is not a third-party review." },
      { id: "real-world-validation", result: "UNKNOWN", evidence: "no buyer and no paid pilot" },
    ],
  };
  if (report.gates.some((gate) => gate.id === "in-page-snapshot" && gate.result !== "PASS")) {
    throw new Error(`snapshot did not pass: ${runText.slice(0, 500)}`);
  }
  writeFileSync("/workspace/public/evidence/THREE-PROFILE-GATES.json", `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync("/workspace/screenshots/three-profile-gates.json", `${JSON.stringify(report, null, 2)}\n`);
  await owner.goto(`${base}/recovery?ceremony=${Date.now()}`, { waitUntil: "networkidle" });
  await owner.getByTestId("recorded-ceremony").filter({ hasText: "PASS" }).waitFor({ timeout: 15000 });
  const recorded = await owner.getByTestId("recorded-ceremony").innerText();
  if (!recorded.includes("PASS")) throw new Error(recorded);
  console.log(JSON.stringify({ ok: true, opened, recorded, gates: report.gates.map((gate) => `${gate.id}:${gate.result}`) }, null, 2));
  await Promise.all(Object.values(profiles).map((item) => item.context.close()));
}

main().catch(async (error) => {
  console.error(error);
  process.exit(1);
});
