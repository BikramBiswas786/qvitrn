/** Additive prover backend selector for STARK jobbatches. */
export type ProverBackend = "risc0-stark" | "sp1-stark";

export const PROVER_BACKENDS: { id: ProverBackend; label: string }[] = [
  { id: "risc0-stark", label: "risc0-stark (default — shipped)" },
  { id: "sp1-stark", label: "sp1-stark (SP1 compressed STARK — additive)" },
];

export const PROVER_BACKEND_HONESTY =
  "Additive prover backend mode. Default risc0-stark uses the shipped Kaspa-style ML-DSA guest. sp1-stark uses Succinct SP1 compressed STARK proofs (pqSound=true only without Groth16/Plonk wrap). Groth16/Plonk wraps are never pqSound.";

export function sp1ToolchainPresent(): boolean {
  try {
    const { existsSync } = require("node:fs") as typeof import("node:fs");
    return (
      existsSync(`${process.env.HOME ?? ""}/.sp1/bin/cargo-prove`) ||
      existsSync(`${process.env.HOME ?? ""}/.sp1`) ||
      existsSync("/usr/local/bin/cargo-prove")
    );
  } catch {
    return false;
  }
}
