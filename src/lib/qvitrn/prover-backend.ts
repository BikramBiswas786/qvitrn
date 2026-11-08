/** Additive prover backend selector for STARK jobbatches. */
export type ProverBackend = "risc0-stark" | "sp1-stark";

export const PROVER_BACKENDS: { id: ProverBackend; label: string }[] = [
  { id: "risc0-stark", label: "risc0-stark (default — shipped)" },
  { id: "sp1-stark", label: "sp1-stark (alternative backend — toolchain optional)" },
];

export const PROVER_BACKEND_HONESTY =
  "Additive prover backend mode. Default risc0-stark uses the shipped Kaspa-style ML-DSA guest. sp1-stark is selectable: when the SP1 toolchain is absent, the desk records a journal-compatible intent note and refuses to claim pqSound. Groth16 wraps are never pqSound.";

export function sp1ToolchainPresent(): boolean {
  // Detect common SP1 install markers without shelling out in edge.
  try {
    const { existsSync } = require("node:fs") as typeof import("node:fs");
    return existsSync(`${process.env.HOME ?? ""}/.sp1`) || existsSync("/usr/local/bin/cargo-prove");
  } catch {
    return false;
  }
}
