import { createHash, randomBytes } from "node:crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

export const BRIDGE_V = "q-vitrn/pq-bridge@1";
export const RAILS = ["midnight", "starknet", "hedera"] as const;
export type Rail = (typeof RAILS)[number];

export const ASSETS = {
  midnight: "preview-tNIGHT-raw",
  starknet: "sepolia-qvusd-raw",
  hedera: "hedera-testnet-topic-note",
} as const;

export type BridgeIntent = {
  v: typeof BRIDGE_V;
  source: Rail;
  dest: Rail;
  witness: Rail;
  amount: number;
  nonce: string;
  expiry: number;
  assets: typeof ASSETS;
};

const desk = ml_dsa65.keygen(randomBytes(32));

export function canonicalIntent(intent: BridgeIntent): string {
  return JSON.stringify({
    v: intent.v,
    source: intent.source,
    dest: intent.dest,
    witness: intent.witness,
    amount: intent.amount,
    nonce: intent.nonce,
    expiry: intent.expiry,
    assets: {
      midnight: intent.assets.midnight,
      starknet: intent.assets.starknet,
      hedera: intent.assets.hedera,
    },
  });
}

export function intentDigest(intent: BridgeIntent): string {
  return createHash("sha384").update(canonicalIntent(intent)).digest("hex");
}

export function deskPublicKey(): string {
  return Buffer.from(desk.publicKey).toString("hex");
}

export function sealIntent(intent: BridgeIntent): { digest: string; signature: string; publicKey: string } {
  const message = new TextEncoder().encode(canonicalIntent(intent));
  const signature = ml_dsa65.sign(message, desk.secretKey);
  return { digest: intentDigest(intent), signature: Buffer.from(signature).toString("hex"), publicKey: deskPublicKey() };
}

export function verifyIntent(intent: BridgeIntent, signatureHex: string, publicKeyHex: string): boolean {
  if (!/^[0-9a-f]+$/i.test(signatureHex) || !/^[0-9a-f]+$/i.test(publicKeyHex)) return false;
  try {
    return ml_dsa65.verify(Buffer.from(signatureHex, "hex"), new TextEncoder().encode(canonicalIntent(intent)), Buffer.from(publicKeyHex, "hex"));
  } catch {
    return false;
  }
}

function isRail(value: unknown): value is Rail {
  return value === "midnight" || value === "starknet" || value === "hedera";
}

export function witnessFor(source: Rail, dest: Rail): Rail {
  const left = RAILS.find((rail) => rail !== source && rail !== dest);
  if (!left) throw new Error("Pick two different rails.");
  return left;
}

export function buildIntent(input: { source?: unknown; dest?: unknown; amount?: unknown; nonce?: unknown; expiry?: unknown }): { ok: true; intent: BridgeIntent } | { ok: false; detail: string } {
  if (!isRail(input.source) || !isRail(input.dest) || input.source === input.dest) {
    return { ok: false, detail: "Pick two different rails: Midnight, Starknet, or Hedera." };
  }
  const amount = Math.trunc(Number(input.amount));
  if (!Number.isInteger(amount) || amount < 1 || amount > 100) {
    return { ok: false, detail: "Amount must be a whole number from 1 to 100. These are raw test units, not the same asset." };
  }
  const nonce = String(input.nonce || "");
  if (!/^[0-9a-z]{8,80}$/i.test(nonce)) return { ok: false, detail: "Nonce must be 8 to 80 letters or digits." };
  const expiry = Math.trunc(Number(input.expiry));
  const now = Date.now();
  if (!Number.isFinite(expiry) || expiry < now || expiry > now + 15 * 60 * 1000) {
    return { ok: false, detail: "Expiry must be within the next 15 minutes." };
  }
  return {
    ok: true,
    intent: {
      v: BRIDGE_V,
      source: input.source,
      dest: input.dest,
      witness: witnessFor(input.source, input.dest),
      amount,
      nonce,
      expiry,
      assets: ASSETS,
    },
  };
}
