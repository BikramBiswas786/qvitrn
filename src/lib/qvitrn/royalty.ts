import { BPS, NETWORK_FEE_BPS } from "./constants";

export type Royalty = {
  grossMicroUsd: number;
  feeMicroUsd: number;
  netMicroUsd: number;
};

export function quoteRoyalty(
  units: number,
  rateMicroUsd: number,
): { ok: true } & Royalty | { ok: false; detail: string } {
  if (!Number.isSafeInteger(units) || units < 0) {
    return { ok: false, detail: "Units must be a non-negative integer." };
  }
  if (!Number.isSafeInteger(rateMicroUsd) || rateMicroUsd < 0) {
    return { ok: false, detail: "Rate must be a non-negative integer." };
  }
  if (rateMicroUsd !== 0 && units > Math.floor(Number.MAX_SAFE_INTEGER / rateMicroUsd)) {
    return { ok: false, detail: "Gross royalty does not fit a safe integer." };
  }
  const grossMicroUsd = units * rateMicroUsd;
  const feeMicroUsd = Math.floor((grossMicroUsd * NETWORK_FEE_BPS) / BPS);
  return { ok: true, grossMicroUsd, feeMicroUsd, netMicroUsd: grossMicroUsd - feeMicroUsd };
}

export function formatMicroUsd(micro: number): string {
  const whole = Math.floor(micro / 1_000_000);
  const frac = String(micro % 1_000_000).padStart(6, "0");
  return `${whole}.${frac}`;
}
