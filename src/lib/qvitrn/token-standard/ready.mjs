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
  const circuitOk = source.includes("ed25519Verify<32>")
    && !/ml_dsa/.test(source)
    && stamp.includes(sha256)
    && stamp.includes("deployed: true")
    && stamp.includes("checked: true")
    && stamp.includes("d7a49c40bbece5c0d9dbd9b973edc708d657d3ae5f3e8f2405e54f551edb89a5")
    && stamp.includes("5c23e4fb08bcd36e529fd4768296f321fd262deb91911ce0ad75f746d479b12a");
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
      deployed: true,
      network: "preview",
      address: "d7a49c40bbece5c0d9dbd9b973edc708d657d3ae5f3e8f2405e54f551edb89a5",
      registerTx: "27e9613abd4d0d8ec7f8f96dc95126fa69017d8c37205108023429d430411174",
      registerBlock: 353465,
      binding: "5c23e4fb08bcd36e529fd4768296f321fd262deb91911ce0ad75f746d479b12a",
      checked: true,
    },
  };
}
