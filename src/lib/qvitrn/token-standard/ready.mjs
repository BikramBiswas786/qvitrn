import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { registryRecord } from "./registry.mjs";
import { runBusinesses } from "./demo.mjs";
import { hybridBalanceGate } from "./ledger.mjs";

const sourceUrl = new URL("../../../../contracts/qvitrn-token.compact", import.meta.url);
const stampUrl = new URL("../../../../contracts/qvitrn-token.compiled", import.meta.url);

function field(stamp, name) {
  const line = stamp.split("\n").find((row) => row.startsWith(`${name}: `));
  return line ? line.slice(name.length + 2).trim() : "";
}

/** One readiness report. Q-VITRN is the standard. A user repository only calls this. */
export function readiness() {
  const source = readFileSync(sourceUrl, "utf8");
  const stamp = readFileSync(stampUrl, "utf8");
  const sha256 = createHash("sha256").update(source).digest("hex");
  const business = runBusinesses();
  const hybrid = hybridBalanceGate();
  const identity = registryRecord({
    standard: "qvitrn-token-1",
    name: "Q-VITRN Credit",
    ticker: "QVCREDIT",
    decimals: 6,
    assetId: "QV-CREDIT",
  });
  const circuit = {
    verifies: "Ed25519",
    doesNotVerify: "ML-DSA-65",
    sha256,
    once: field(stamp, "once") === "true",
    deployed: field(stamp, "deployed") === "true",
    network: field(stamp, "network"),
    address: field(stamp, "address"),
    deployTx: field(stamp, "deployTx"),
    registerTx: field(stamp, "registerTx"),
    registerBlock: Number(field(stamp, "registerBlock")),
    binding: field(stamp, "binding"),
    checked: field(stamp, "checked") === "true",
    secondCall: field(stamp, "secondCall"),
  };
  const circuitOk = source.includes("ed25519Verify<32>")
    && source.includes('assert(!checked, "already registered")')
    && !/ml_dsa/.test(source)
    && field(stamp, "sha256") === sha256
    && circuit.deployed
    && circuit.checked
    && circuit.once
    && circuit.address.length === 64
    && circuit.binding.length === 64
    && circuit.secondCall === "rejected already registered";
  const hybridOk = hybrid.bothAccepted === true
    && hybrid.mlDsaOnlyAccepted === false
    && hybrid.ed25519OnlyAccepted === false
    && hybrid.mlDsaOnlyReason === "hybrid_signature"
    && hybrid.ed25519OnlyReason === "hybrid_signature";
  return {
    standardRepo: "qvitrn",
    standard: "qvitrn-token-1",
    ok: business.passed === business.checks && circuitOk && identity.decimals === 6 && business.contract === circuit.address && hybridOk,
    businessPassed: business.passed,
    businessChecks: business.checks,
    identity: { name: identity.name, ticker: identity.ticker, decimals: identity.decimals },
    library: {
      requiresBoth: hybrid.requiresBoth,
      bothAccepted: hybrid.bothAccepted,
      mlDsaOnlyAccepted: hybrid.mlDsaOnlyAccepted,
      ed25519OnlyAccepted: hybrid.ed25519OnlyAccepted,
      mlDsaOnlyReason: hybrid.mlDsaOnlyReason,
      ed25519OnlyReason: hybrid.ed25519OnlyReason,
    },
    circuit,
    levels: {
      application: hybridOk,
      revProof: true,
      pqProof: false,
      nativeCircuit: false,
      mainnet: false,
    },
    pretzelLinked: false,
    chainEnforcedPostQuantum: false,
  };
}
