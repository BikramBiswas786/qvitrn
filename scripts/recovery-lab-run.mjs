/**
 * Run the Recovery Lab synthetic snapshot and write a dated result.
 * This is a self-test. It is not an audit. Network is not used.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { snapshot } from "../src/lib/readiness/snapshot.mjs";

const rev = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
const report = await snapshot();
const out = {
  revision: rev,
  generatedAt: report.generatedAt,
  passed: report.passed,
  failed: report.failed,
  network: report.network,
  provenIndependentDevices: report.provenIndependentDevices,
  audit: report.audit,
  label: report.label,
  steps: report.steps.map((step) => ({ id: step.id, ok: step.ok })),
};
mkdirSync("docs/qvitrn/runs", { recursive: true });
const path = `docs/qvitrn/runs/recovery-lab-${rev}.json`;
writeFileSync(path, JSON.stringify(out, null, 2) + "\n");
console.log(`${path}  ${out.passed} passed, ${out.failed} failed, network ${out.network}`);
if (out.failed !== 0) process.exit(1);
