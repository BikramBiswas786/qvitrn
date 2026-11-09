/**
 * Two-wallet modes for /bridge-fraud and /royalty-gate (additive; the desk-wallet modes stay the default).
 * Every message here is signed in the browser with the wallet's own ML-DSA-65 key, the one bound in
 * PQSpendGate at set-up. The desk checks the key hash against the gate before it acts.
 */
export const PARTY_BRIDGE_MODE = "two-wallet";
export const ROYALTY_OFFER_SCHEMA = "q-vitrn/royalty-offer@1";
export const ROYALTY_COLLECT_SCHEMA = "q-vitrn/royalty-collect@1";
export const BRIDGE_FINALIZE_SCHEMA = "q-vitrn/bridge-fraud-finalize@1";
export const PARTY_MAX_WINDOW_SEC = 900;

/** What the payer pays for: the request hash of the gate payment is sha384 of this JSON. */
export function bridgeBondRequest(claimHash: string) {
  return { bridgeBond: claimHash };
}
export function royaltyOfferRequest(checkpointHash: string, beneficiary: string, nonce: string) {
  return { royaltyOffer: checkpointHash, beneficiary, nonce };
}

export function collectCanonical(input: { offerSequence: string; beneficiary: string; checkpointHash: string }): string {
  return [ROYALTY_COLLECT_SCHEMA, `offer=${input.offerSequence}`, `beneficiary=${input.beneficiary}`, `checkpoint=${input.checkpointHash}`].join("\n");
}

export function finalizeCanonical(input: { claimSequence: string; claimer: string; claimHash: string }): string {
  return [BRIDGE_FINALIZE_SCHEMA, `claim=${input.claimSequence}`, `claimer=${input.claimer}`, `claimHash=${input.claimHash}`].join("\n");
}

export const PARTY_HONESTY =
  "Two-wallet mode: both sides are real user wallets, each with its own ML-DSA-65 key bound in PQSpendGate. The payer's bond or royalty is a gate payment from its own credit to the gate treasury (the operator account); the desk then pays the same amount from the treasury to the other wallet only after it checks that wallet's own lattice signature. The desk still runs the server, holds the treasury and sends the topic messages. Prototype, tiny amounts, testnet.";
