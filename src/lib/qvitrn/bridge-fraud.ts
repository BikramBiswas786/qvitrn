import { sha384Text } from "./hash";
import { fromHex, utf8 } from "./bytes";
import { ML_DSA_65 } from "./constants";
import { verifyMlDsa65 } from "./mldsa";

export const BRIDGE_FRAUD_SCHEMA = "q-vitrn/bridge-fraud@1";
export const BRIDGE_FRAUD_CHALLENGE_SCHEMA = "q-vitrn/bridge-fraud-challenge@1";
export const BRIDGE_FRAUD_RESOLVE_SCHEMA = "q-vitrn/bridge-fraud-resolve@1";

export const BRIDGE_FRAUD_HONESTY =
  "I5 research prototype: optimistic bridge fraud-challenge on Hedera testnet with tiny QVUSD amounts. A claim is optimistic for a challenge window; a ML-DSA-65 fraud proof (conflicting header) wins the bond. Clearly labeled prototype — no real TVL. Desk-held test keys. Academic PoC.";

export type BridgeFraudClaim = {
  v: typeof BRIDGE_FRAUD_SCHEMA;
  chain: "ethereum-sepolia" | "bitcoin-testnet";
  height: number;
  blockHash: string;
  claimer: string;
  bondAmount: number;
  challengeWindowSec: number;
  nonce: string;
};

export type BridgeFraudChallenge = {
  v: typeof BRIDGE_FRAUD_CHALLENGE_SCHEMA;
  claimHash: string;
  conflictingBlockHash: string;
  challenger: string;
  nonce: string;
};

export function claimCanonical(c: BridgeFraudClaim): string {
  return [
    BRIDGE_FRAUD_SCHEMA,
    `chain=${c.chain}`,
    `height=${c.height}`,
    `blockHash=${c.blockHash.toLowerCase()}`,
    c.claimer,
    String(c.bondAmount),
    String(c.challengeWindowSec),
    c.nonce,
  ].join("\n");
}

export function claimHashOf(c: BridgeFraudClaim): string {
  return sha384Text(claimCanonical(c));
}

export function challengeCanonical(ch: BridgeFraudChallenge): string {
  return [
    BRIDGE_FRAUD_CHALLENGE_SCHEMA,
    ch.claimHash,
    `conflict=${ch.conflictingBlockHash.toLowerCase()}`,
    ch.challenger,
    ch.nonce,
  ].join("\n");
}

export function challengeMessageBytes(ch: BridgeFraudChallenge): Uint8Array {
  return utf8(challengeCanonical(ch));
}

export function verifyChallengeSig(input: {
  challenge: BridgeFraudChallenge;
  signatureHex: string;
  pkHex: string;
}): boolean {
  const sig = fromHex(input.signatureHex.replace(/^0x/, "").toLowerCase());
  const pk = fromHex(input.pkHex.replace(/^0x/, "").toLowerCase());
  if (sig.length !== ML_DSA_65.signatureBytes || pk.length !== ML_DSA_65.publicKeyBytes) return false;
  return verifyMlDsa65(sig, challengeMessageBytes(input.challenge), pk);
}

/** Fraud if conflicting hash differs from claim at same height narrative. */
export function isFraudulent(claim: BridgeFraudClaim, conflictingBlockHash: string): boolean {
  const conflict = conflictingBlockHash.replace(/^0x/, "").toLowerCase();
  return /^[0-9a-f]{64}$/.test(conflict) && conflict !== claim.blockHash.toLowerCase();
}
