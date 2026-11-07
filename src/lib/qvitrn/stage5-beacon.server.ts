import { createHash } from "node:crypto";

const CHAIN = "https://api.drand.sh/public";

export type BeaconCheck = {
  sequence: 30;
  round: number;
  source: "drand";
  qrng: false;
  hashMatch: boolean;
  blsChecked: false;
  detail: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function hex(value: unknown, length: number): string | null {
  return typeof value === "string" && new RegExp(`^[0-9a-f]{${length}}$`).test(value) ? value : null;
}

export function canonicalBeacon(pulse: { randomness: string; round: number; signature: string }): string {
  return `{"chain":"${CHAIN}","qrng":false,"randomness":"${pulse.randomness}","round":${pulse.round},"signature":"${pulse.signature}","source":"drand"}\n`;
}

export async function checkStage5Beacon(anchor: unknown): Promise<BeaconCheck | null> {
  if (!isRecord(anchor) || anchor.path !== "drand-pulse" || anchor.round !== 6621327) return null;
  const topicHash = hex(anchor.sha384, 96);
  let pulse: { round?: number; randomness?: string; signature?: string } = {};
  try {
    const response = await fetch(`${CHAIN}/6621327`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn/1" },
    });
    if (response.ok) pulse = (await response.json()) as { round?: number; randomness?: string; signature?: string };
  } catch {
    pulse = {};
  }
  const liveRandomness = hex(pulse.randomness, 64);
  const liveSignature = hex(pulse.signature, 192);
  const rebuilt =
    pulse.round === 6621327 && liveRandomness && liveSignature
      ? canonicalBeacon({ randomness: liveRandomness, round: 6621327, signature: liveSignature })
      : null;
  const hashMatch = Boolean(rebuilt && topicHash && createHash("sha384").update(rebuilt).digest("hex") === topicHash);
  return {
    sequence: 30,
    round: 6621327,
    source: "drand",
    qrng: false,
    hashMatch,
    blsChecked: false,
    detail: hashMatch
      ? "The topic hash matches a file rebuilt from the drand HTTP response. The signature is inside that file. It was not checked against the group public key."
      : "The drand round was fetched. The topic hash does not match the rebuilt file.",
  };
}
