/**
 * Three isolated browser profiles for the recovery handoff.
 * Each context has its own storage. This is not three human-held devices.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.GATE_URL ?? "http://127.0.0.1:8080";
const outDir = "/workspace/screenshots";
mkdirSync(outDir, { recursive: true });

function publicOnly(value, label) {
  const text = JSON.stringify(value);
  if (/secretKey|secretKeyB64|ownerKey/.test(text)) throw new Error(`${label} carried a secret`);
  return JSON.parse(text);
}

async function note(page) {
  return page.getByTestId("profile-note").innerText();
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const contexts = {
    g1: await browser.newContext(),
    g2: await browser.newContext(),
    g3: await browser.newContext(),
    owner: await browser.newContext(),
    claimant: await browser.newContext(),
  };
  const pages = {};
  for (const [name, context] of Object.entries(contexts)) {
    pages[name] = await context.newPage();
    await pages[name].goto(`${base}/recovery`, { waitUntil: "domcontentloaded" });
    await pages[name].getByRole("heading", { name: "Recovery readiness lab" }).waitFor();
  }

  const cards = [];
  for (const index of [1, 2, 3]) {
    const page = pages[`g${index}`];
    await page.getByTestId(`role-guardian-${index}`).click();
    await page.getByTestId(`generate-guardian-${index}`).click();
    await page.getByTestId("profile-note").filter({ hasText: `Guardian ${index}` }).waitFor();
    const stored = await page.evaluate((n) => JSON.parse(localStorage.getItem(`qv-rehearsal:v1:guardian-${n}`)), index);
    cards.push(publicOnly(stored.publicCard, `guardian ${index} card`));
    await page.screenshot({ path: `${outDir}/profile-guardian-${index}.png` });
  }

  const owner = pages.owner;
  await owner.getByTestId("role-owner").click();
  await owner.getByTestId("public-cards").fill(JSON.stringify(cards));
  await owner.getByTestId("seal-imported").click();
  await owner.getByTestId("profile-note").filter({ hasText: "Owner key opened" }).waitFor({ timeout: 30000 });
  const ownerStored = await owner.evaluate(() => JSON.parse(localStorage.getItem("qv-rehearsal:v1:owner")));
  const publicPack = publicOnly(ownerStored.publicPack, "public pack");
  if (!ownerStored.ownerKey?.secretKeyB64) throw new Error("owner key missing from owner profile");
  await owner.screenshot({ path: `${outDir}/profile-owner.png` });

  const claimant = pages.claimant;
  await claimant.getByTestId("role-claimant").click();
  await claimant.getByTestId("new-claimant").click();
  await claimant.getByTestId("profile-note").filter({ hasText: "Claimant" }).waitFor();
  const claimantStored = await claimant.evaluate(() => JSON.parse(localStorage.getItem("qv-rehearsal:v1:claimant")));
  const claimantPublic = publicOnly(claimantStored.publicCard, "claimant card");

  const releases = [];
  for (const index of [1, 2]) {
    const page = pages[`g${index}`];
    await page.getByTestId("pack-json").fill(JSON.stringify(publicPack));
    await page.getByTestId("claimant-public").fill(JSON.stringify(claimantPublic));
    await page.getByTestId("release-stored").click();
    await page.getByTestId("profile-note").filter({ hasText: "Release from" }).waitFor({ timeout: 20000 });
    const release = await page.evaluate((n) => JSON.parse(localStorage.getItem(`qv-rehearsal:v1:guardian-${n}:release`)), index);
    releases.push(publicOnly(release, `release ${index}`));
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
  await claimant.screenshot({ path: `${outDir}/profile-claimant.png` });

  await owner.getByRole("button", { name: "Run the synthetic recovery" }).click();
  await owner.getByRole("heading", { name: "This run" }).waitFor({ timeout: 60000 });
  const runText = await owner.locator("main").innerText();
  await owner.screenshot({ path: `${outDir}/profile-gates.png` });

  const isolation = await pages.g1.evaluate(() => ({
    hasOwn: Boolean(localStorage.getItem("qv-rehearsal:v1:guardian-1")),
    hasOther: Boolean(localStorage.getItem("qv-rehearsal:v1:guardian-2")),
    hasOwner: Boolean(localStorage.getItem("qv-rehearsal:v1:owner")),
  }));
  if (!isolation.hasOwn || isolation.hasOther || isolation.hasOwner) {
    throw new Error(`profiles were not isolated: ${JSON.stringify(isolation)}`);
  }

  const report = {
    type: "qv-three-profile-gates@1",
    generatedAt: new Date().toISOString(),
    url: base,
    profiles: 3,
    extraContexts: ["owner", "claimant"],
    paidPilot: false,
    humanDevices: false,
    isolatedBrowserProfiles: true,
    opened,
    oneShare,
    isolation,
    snapshotVisible: /passed/.test(runText),
    gates: [
      { id: "three-isolated-profiles", result: "PASS", evidence: "three Chromium contexts generated guardian keys; storage did not cross" },
      { id: "public-card-handoff", result: "PASS", evidence: "owner sealed from public cards only; two releases opened the synthetic file; one release did not" },
      { id: "in-page-snapshot", result: /0 failed/.test(runText) ? "PASS" : "UNKNOWN", evidence: "owner profile ran the synthetic recovery snapshot" },
      { id: "multi-device-ceremony", result: "UNKNOWN", evidence: "three isolated browser profiles on one machine are not three human-held devices" },
      { id: "audit", result: "UNKNOWN", evidence: "NOT AUDITED" },
      { id: "real-world-validation", result: "UNKNOWN", evidence: "no buyer, no paid pilot" },
    ],
  };
  writeFileSync("/workspace/public/evidence/THREE-PROFILE-GATES.json", JSON.stringify(report, null, 2) + "\n");
  writeFileSync("/workspace/screenshots/three-profile-gates.json", JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ ok: true, opened, gates: report.gates.map((gate) => `${gate.id}:${gate.result}`) }, null, 2));
  await browser.close();
}

main().catch(async (error) => {
  console.error(error);
  process.exit(1);
});
