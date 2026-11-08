import { sha384Hex, sha384Text } from "./hash";
import { fromHex, toHex, utf8 } from "./bytes";
import { ML_DSA_65, TOKEN_ID } from "./constants";
import { verifyMlDsa65 } from "./mldsa";

export const AUCTION2_SCHEMA = "q-vitrn/auction2@1";
export const AUCTION2_COMMIT_SCHEMA = "q-vitrn/auction2-commit@1";
export const AUCTION2_REVEAL_SCHEMA = "q-vitrn/auction2-reveal@1";
export const AUCTION2_DRAW_SCHEMA = "q-vitrn/auction2-draw@1";

export const AUCTION2_HONESTY =
  "I4 Dual-path randomness auction. Primary seed = drand round; optional certified-randomness slot (qrng stays false unless a real certified source is wired). PQ seed-commit = SHA-384(ML-DSA-65 signature over the draw domain) — documented honestly as a deterministic PQ signature hash, NOT a formal lattice VRF. Winner from commit-reveal bids mixed with the dual-path seed. Academic desk PoC.";

export type Auction2BidCommit = {
  v: typeof AUCTION2_COMMIT_SCHEMA;
  auctionId: string;
  accountId: string;
  commitment: string; // SHA-384 of reveal canonical
  pkSha384: string;
};

export type Auction2BidReveal = {
  v: typeof AUCTION2_REVEAL_SCHEMA;
  auctionId: string;
  accountId: string;
  price: number;
  size: number;
  salt: string;
};

export function bidRevealCanonical(r: Auction2BidReveal): string {
  return [AUCTION2_REVEAL_SCHEMA, r.auctionId, r.accountId, String(r.price), String(r.size), r.salt].join("\n");
}

export function bidCommitmentOf(r: Auction2BidReveal): string {
  return sha384Text(bidRevealCanonical(r));
}

export function seedCommitCanonical(input: {
  auctionId: string;
  drandRound: number;
  drandRandomness: string;
  certifiedSlot: string | null;
  qrng: boolean;
}): string {
  return [
    AUCTION2_DRAW_SCHEMA,
    input.auctionId,
    `drandRound=${input.drandRound}`,
    `drand=${input.drandRandomness.toLowerCase()}`,
    `certified=${input.certifiedSlot ?? "none"}`,
    `qrng=${input.qrng ? "true" : "false"}`,
  ].join("\n");
}

/** Deterministic PQ seed: SHA-384 of ML-DSA-65 signature over seedCommitCanonical. Not a formal VRF. */
export function pqSeedFromSignature(signatureHex: string): string {
  return sha384Hex(fromHex(signatureHex.replace(/^0x/, "").toLowerCase()));
}

export function mixDrawSeed(input: {
  drandRandomness: string;
  pqSeed: string;
  certifiedSlot: string | null;
}): string {
  return sha384Text(
    ["q-vitrn/auction2-mix@1", input.drandRandomness.toLowerCase(), input.pqSeed, input.certifiedSlot ?? "none"].join(
      "\n",
    ),
  );
}

export function pickWinner(input: {
  mixedSeed: string;
  reveals: Auction2BidReveal[];
}): { ok: true; winner: Auction2BidReveal; score: string; detail: string } | { ok: false; detail: string } {
  if (input.reveals.length === 0) return { ok: false, detail: "No reveals." };
  let best: Auction2BidReveal | null = null;
  let bestScore = "";
  for (const r of input.reveals) {
    const score = sha384Text(`${input.mixedSeed}\n${bidRevealCanonical(r)}`);
    if (!best || score < bestScore) {
      best = r;
      bestScore = score;
    }
  }
  return {
    ok: true,
    winner: best!,
    score: bestScore,
    detail: "Winner = min SHA-384(mixedSeed || reveal). Commit-reveal + dual-path seed.",
  };
}

export function verifyPqSeedSig(input: {
  message: Uint8Array;
  signatureHex: string;
  pkHex: string;
}): boolean {
  const sig = fromHex(input.signatureHex.replace(/^0x/, "").toLowerCase());
  const pk = fromHex(input.pkHex.replace(/^0x/, "").toLowerCase());
  if (sig.length !== ML_DSA_65.signatureBytes || pk.length !== ML_DSA_65.publicKeyBytes) return false;
  return verifyMlDsa65(sig, input.message, pk);
}

export { toHex, utf8, TOKEN_ID, sha384Text };
