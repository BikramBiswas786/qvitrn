import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { registryRecord } from "./registry.mjs";
import { runBusinesses } from "./demo.mjs";

const sourceUrl = new URL("../../../../contracts/qvitrn-token.compact", import.meta.url);
const stampUrl = new URL("../../../../contracts/qvitrn-token.compiled", import.meta.url);

/** One readiness report. Q-VITRN is the standard. A user repository only calls this. */
export function readiness() {
  const source = readFileSync(sourceUrl, "utf8");
  const stamp = readFileSync(stampUrl, "utf8");
  const sha256 = createHash("sha256").update(source).digest("hex");
  const business = runBusinesses();
  const identity = registryRecord({
    standard: "qvitrn-token-1",
    name: "Q-VITRN Credit",
    ticker: "QVCREDIT",
    decimals: 6,
    assetId: "QV-CREDIT",
  });
  const circuitOk = source.includes("ed25519Verify<32>") && !/ml_dsa/.test(source) && stamp.includes(sha256) && stamp.includes("deployed: false");
  return {
    standardRepo: "qvitrn",
    standard: "qvitrn-token-1",
    ok: business.passed === business.checks && circuitOk && identity.decimals === 6,
    businessPassed: business.passed,
    businessChecks: business.checks,
    identity: { name: identity.name, ticker: identity.ticker, decimals: identity.decimals },
    circuit: {
      verifies: "Ed25519",
      doesNotVerify: "ML-DSA-65",
      sha256,
      deployed: false,
    },
  };
}
