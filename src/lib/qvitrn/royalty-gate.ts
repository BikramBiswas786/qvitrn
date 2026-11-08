import { sha384Text } from "./hash";
import { utf8 } from "./bytes";
import { ML_DSA_65, TOKEN_ID } from "./constants";
import { verifyMlDsa65 } from "./mldsa";
import { fromHex } from "./bytes";

export const ROYALTY_GATE_SCHEMA = "q-vitrn/royalty-gate@1";
export const ROYALTY_GATE_CHECKPOINT_SCHEMA = "q-vitrn/royalty-checkpoint@1";

export const ROYALTY_GATE_HONESTY =
  "W13 research prototype: checkpoint-gated royalty. A tiny QVUSD royalty pays only after an HCS checkpoint (ML-DSA-65) confirms the prior epoch root. No real TVL. Desk-held test keys. Academic PoC — not production.";

export type RoyaltyCheckpoint = {
  v: typeof ROYALTY_GATE_CHECKPOINT_SCHEMA;
  epoch: number;
  epochRoot: string;
  priorSequence: string | null;
  nonce: string;
};

export type RoyaltyGatePayment = {
  v: typeof ROYALTY_GATE_SCHEMA;
  checkpointHash: string;
  beneficiary: string;
  amount: number;
  tokenId: string;
  nonce: string;
};

export function checkpointCanonical(c: RoyaltyCheckpoint): string {
  return [
    ROYALTY_GATE_CHECKPOINT_SCHEMA,
    `epoch=${c.epoch}`,
    `epochRoot=${c.epochRoot.toLowerCase()}`,
    `priorSequence=${c.priorSequence ?? "none"}`,
    c.nonce,
  ].join("\n");
}

export function checkpointHashOf(c: RoyaltyCheckpoint): string {
  return sha384Text(checkpointCanonical(c));
}

export function checkpointMessageBytes(c: RoyaltyCheckpoint): Uint8Array {
  return utf8(checkpointCanonical(c));
}

export function royaltyGateCanonical(p: RoyaltyGatePayment): string {
  return [
    ROYALTY_GATE_SCHEMA,
    p.checkpointHash,
    p.beneficiary,
    String(p.amount),
    p.tokenId,
    p.nonce,
  ].join("\n");
}

export function royaltyGateMessageBytes(p: RoyaltyGatePayment): Uint8Array {
  return utf8(royaltyGateCanonical(p));
}

export function verifyRoyaltyGateSig(input: {
  payment: RoyaltyGatePayment;
  signatureHex: string;
  pkHex: string;
}): boolean {
  const sig = fromHex(input.signatureHex.replace(/^0x/, "").toLowerCase());
  const pk = fromHex(input.pkHex.replace(/^0x/, "").toLowerCase());
  if (sig.length !== ML_DSA_65.signatureBytes || pk.length !== ML_DSA_65.publicKeyBytes) return false;
  return verifyMlDsa65(sig, royaltyGateMessageBytes(input.payment), pk);
}

export { TOKEN_ID };
