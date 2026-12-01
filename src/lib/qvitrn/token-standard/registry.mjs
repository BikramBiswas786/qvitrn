import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

const NAME = /^[\x20-\x7e]{1,32}$/;
const TICKER = /^[A-Z][A-Z0-9]{0,11}$/;

export function decimalsPad(decimals) {
  if (!Number.isSafeInteger(decimals) || decimals < 0 || decimals > 18) throw new Error("decimals must be 0 to 18");
  const bytes = new Uint8Array(32);
  bytes[0] = 1;
  bytes[31] = decimals;
  return bytes;
}

function commit(label, text) {
  return sha256(new TextEncoder().encode(`${label}${text}`));
}

export function assertIdentity({ name, ticker, decimals }) {
  if (typeof name !== "string" || !NAME.test(name) || name.trim() !== name) throw new Error("name must be 1 to 32 visible characters");
  if (typeof ticker !== "string" || !TICKER.test(ticker)) throw new Error("ticker must be 1 to 12 letters or digits");
  decimalsPad(decimals);
}

/** Fields a wallet can read. Aligned with the open token-registry MPS: name, ticker, decimals. */
export function registryRecord(state) {
  assertIdentity(state);
  return {
    standard: state.standard,
    name: state.name,
    ticker: state.ticker,
    decimals: state.decimals,
    logo: "",
    assetId: state.assetId,
    nameCommit: bytesToHex(commit("qvitrn/name@1:", state.name)),
    tickerCommit: bytesToHex(commit("qvitrn/ticker@1:", state.ticker)),
    decimalsPad: bytesToHex(decimalsPad(state.decimals)),
    circuit: "register",
    circuitVerifies: "Ed25519",
    circuitDoesNotVerify: "ML-DSA-65",
  };
}

export function identityCommits(identity) {
  assertIdentity(identity);
  return {
    nameCommit: commit("qvitrn/name@1:", identity.name),
    tickerCommit: commit("qvitrn/ticker@1:", identity.ticker),
    decimalsPad: decimalsPad(identity.decimals),
  };
}
