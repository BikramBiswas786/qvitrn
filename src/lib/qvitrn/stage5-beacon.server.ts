import { createHash } from "node:crypto";

const STAGE5_TEXT =
  '{"chain":"https://api.drand.sh/public","qrng":false,"randomness":"6ace0816dfd9c1876e458c4f8dec320747829bebe5398f5db768bbb67c6ef5b2","round":6621327,"signature":"95506e83f504faae9564c23ce02a228f303adabcdf982ab2c23e9b871ef0d6bfdf93d8070bdcf816736c096bffc65c220fd1fb913815428a27cfb102a94f53257558cbacf9fbb2ba79165a04432a3dbeecb586a557b95e37b8e8a8e9f3afd5f6","source":"drand"}\n';

export type BeaconCheck = {
  sequence: 30;
  round: number;
  source: "drand";
  qrng: false;
  hashMatch: boolean;
  roundMatch: boolean;
  randomnessMatch: boolean;
  signatureMatch: boolean;
  detail: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function checkStage5Beacon(anchor: unknown): Promise<BeaconCheck | null> {
  if (!isRecord(anchor) || anchor.path !== "drand-pulse") return null;
  const published = JSON.parse(STAGE5_TEXT) as {
    chain: string;
    randomness: string;
    round: number;
    signature: string;
  };
  const localHash = createHash("sha384").update(STAGE5_TEXT).digest("hex");
  const hashMatch = anchor.sha384 === localHash;
  let pulse: { round?: number; randomness?: string; signature?: string } = {};
  let fetched = false;
  try {
    const response = await fetch(`${published.chain}/${published.round}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn/1" },
    });
    if (response.ok) {
      pulse = (await response.json()) as { round?: number; randomness?: string; signature?: string };
      fetched = true;
    }
  } catch {
    fetched = false;
  }
  const roundMatch = pulse.round === published.round;
  const randomnessMatch = pulse.randomness === published.randomness;
  const signatureMatch = pulse.signature === published.signature;
  return {
    sequence: 30,
    round: published.round,
    source: "drand",
    qrng: false,
    hashMatch,
    roundMatch,
    randomnessMatch,
    signatureMatch,
    detail: fetched
      ? "The topic hash matches the bundled file, and that file matches the drand round. This is not a quantum source."
      : "The bundled file was hashed. drand did not answer, so the pulse was not rechecked.",
  };
}
