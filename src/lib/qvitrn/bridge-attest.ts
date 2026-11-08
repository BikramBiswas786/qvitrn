import { sha384Hex, sha384Text } from "./hash";
import { fromHex, toHex, utf8 } from "./bytes";
import { verifyMlDsa65 } from "./mldsa";
import { ML_DSA_65 } from "./constants";

export const BRIDGE_ATTEST_SCHEMA = "q-vitrn/bridge-attest@1";

export const BRIDGE_ATTEST_HONESTY =
  "Bridge/light-client PQ attestation desk (QLink + Quorus idea). Desk-held test keys only. Threshold or single ML-DSA-65 over a foreign finalized header digest; HCS is the anchor, not a consensus light client. Academic PoC — not production.";

export type BridgeChain = "ethereum-sepolia" | "bitcoin-testnet";

export type BridgeAttestPayload = {
  v: typeof BRIDGE_ATTEST_SCHEMA;
  chain: BridgeChain;
  height: number;
  blockHash: string;
  observedAt: string;
  source: string;
};

export function bridgeCanonical(payload: BridgeAttestPayload): string {
  return [
    BRIDGE_ATTEST_SCHEMA,
    `chain=${payload.chain}`,
    `height=${payload.height}`,
    `blockHash=${payload.blockHash.toLowerCase()}`,
    `observedAt=${payload.observedAt}`,
    `source=${payload.source}`,
  ].join("\n");
}

export function bridgeMessageBytes(payload: BridgeAttestPayload): Uint8Array {
  return utf8(bridgeCanonical(payload));
}

export function bridgeHashOf(payload: BridgeAttestPayload): string {
  return sha384Hex(bridgeMessageBytes(payload));
}

export function validateBridgePayload(input: {
  chain: string;
  height: number;
  blockHash: string;
  observedAt: string;
  source: string;
}): { ok: true; payload: BridgeAttestPayload } | { ok: false; detail: string } {
  if (input.chain !== "ethereum-sepolia" && input.chain !== "bitcoin-testnet") {
    return { ok: false, detail: "chain must be ethereum-sepolia or bitcoin-testnet." };
  }
  if (!Number.isInteger(input.height) || input.height < 1) {
    return { ok: false, detail: "height must be a positive integer." };
  }
  const blockHash = String(input.blockHash ?? "").replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(blockHash)) {
    return { ok: false, detail: "blockHash must be 32-byte hex." };
  }
  if (typeof input.observedAt !== "string" || !input.observedAt) {
    return { ok: false, detail: "observedAt required (ISO time)." };
  }
  if (typeof input.source !== "string" || input.source.length < 4 || input.source.length > 200) {
    return { ok: false, detail: "source must be a short RPC/URL label." };
  }
  return {
    ok: true,
    payload: {
      v: BRIDGE_ATTEST_SCHEMA,
      chain: input.chain,
      height: input.height,
      blockHash,
      observedAt: input.observedAt,
      source: input.source,
    },
  };
}

export function verifyBridgeAttestSignature(input: {
  payload: BridgeAttestPayload;
  signatureHex: string;
  pkHex: string;
  /** true when one FIPS-204 threshold ML-DSA-65 signature */
  threshold?: boolean;
  t?: number;
  n?: number;
}): { ok: true; messageHash: string; detail: string } | { ok: false; detail: string } {
  const pkHex = input.pkHex.replace(/^0x/, "").toLowerCase();
  const sigHex = input.signatureHex.replace(/^0x/, "").toLowerCase();
  if (pkHex.length !== ML_DSA_65.publicKeyBytes * 2) {
    return { ok: false, detail: "pkHex must be ML-DSA-65 public key." };
  }
  if (sigHex.length !== ML_DSA_65.signatureBytes * 2) {
    return { ok: false, detail: "signatureHex must be ML-DSA-65 signature." };
  }
  const msg = bridgeMessageBytes(input.payload);
  const ok = verifyMlDsa65(fromHex(sigHex), msg, fromHex(pkHex));
  if (!ok) return { ok: false, detail: "ML-DSA-65 verify failed over bridge attestation." };
  const mode = input.threshold
    ? `threshold-ml-dsa-65 (${input.t}-of-${input.n})`
    : "single ml-dsa-65 (desk-held test key)";
  return {
    ok: true,
    messageHash: bridgeHashOf(input.payload),
    detail: `${BRIDGE_ATTEST_HONESTY} Verified ${mode}.`,
  };
}

export { toHex, fromHex, sha384Text };
