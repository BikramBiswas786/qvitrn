/**
 * User-side audit. It does not import the token library.
 * The hash is the Compact runtime's keccak256, which is what the circuit calls.
 */
import { ed25519 } from "@noble/curves/ed25519.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import {
  CompactTypeBytes,
  CompactTypeUnsignedInteger,
  CompactTypeVector,
  keccak256,
} from "@midnight-ntwrk/compact-runtime";
import { readFileSync } from "node:fs";

const bytes = new CompactTypeBytes(32);
const pair = new CompactTypeVector(2, bytes);
const twelve = new CompactTypeVector(12, bytes);
const u64 = new CompactTypeUnsignedInteger(18446744073709551615n, 8);

function pad(text) {
  const out = new Uint8Array(32);
  out.set(new TextEncoder().encode(text));
  return out;
}

export function keyOf(secret) {
  return keccak256(pair, [pad("qvitrn-hybrid-key"), secret]);
}

export function wordOf(value) {
  return keccak256(u64, value);
}

export function intentOf(fields) {
  return keccak256(twelve, [
    pad("qvitrn-hybrid-1"),
    fields.chain,
    fields.contractId,
    fields.asset,
    fields.tokenId,
    fields.previous,
    fields.recipient,
    fields.data,
    fields.op,
    fields.amount,
    fields.nonce,
    fields.nextKey,
  ]);
}

function apply(state, op, amount, token, recipient, data) {
  const next = {
    balance: state.balance,
    owner: state.owner,
    nfts: new Map(state.nfts),
    lots: new Map(state.lots),
    records: new Map(state.records),
  };
  if (op === "issue") next.balance += amount;
  else if (op === "transfer") {
    if (amount > next.balance) return { ok: false, reason: "balance", state };
    next.balance -= amount;
    next.owner = recipient;
  } else if (op === "nft") {
    if (token.every((b) => b === 0)) return { ok: false, reason: "token", state };
    next.nfts.set(bytesToHex(token), bytesToHex(recipient));
  } else if (op === "data") {
    if (token.every((b) => b === 0)) return { ok: false, reason: "token", state };
    if (data.every((b) => b === 0)) return { ok: false, reason: "data", state };
    next.records.set(bytesToHex(token), bytesToHex(data));
  } else if (op === "sft") {
    if (token.every((b) => b === 0)) return { ok: false, reason: "token", state };
    const id = bytesToHex(token);
    const held = next.lots.get(id) || 0;
    if (recipient.every((b) => b === 0)) next.lots.set(id, held + amount);
    else if (amount > held) return { ok: false, reason: "lot", state };
    else {
      next.lots.set(id, held - amount);
      next.owner = recipient;
    }
  } else return { ok: false, reason: "op", state };
  return { ok: true, reason: "", state: next };
}

export function userAudit() {
  const source = readFileSync(new URL("../../../../contracts/qvitrn-hybrid.compact", import.meta.url), "utf8");
  const stamp = readFileSync(new URL("../../../../contracts/qvitrn-hybrid.compiled", import.meta.url), "utf8");
  const secret = new Uint8Array(32).fill(7);
  const registered = keyOf(secret);
  const wrong = keyOf(new Uint8Array(32).fill(8));
  const chain = pad("midnight:preview");
  const contractId = pad("qvitrn-hybrid");
  const asset = pad("QV-HYBRID");
  const previous = pad("state-0");
  const nonce = pad("nonce-0");
  const recipient = pad("recipient");
  const token = pad("lot-7");
  const data = pad("file");
  const amountWord = wordOf(40n);
  const intent = intentOf({
    chain, contractId, asset, tokenId: token, previous, recipient, data, op: pad("sft"), amount: amountWord, nonce, nextKey: new Uint8Array(32),
  });
  const otherChain = intentOf({
    chain: pad("midnight:other"), contractId, asset, tokenId: token, previous, recipient, data, op: pad("sft"), amount: amountWord, nonce, nextKey: new Uint8Array(32),
  });
  const raw = keccak_256(new Uint8Array([
    ...pad("qvitrn-hybrid-key"),
    ...secret,
  ]));
  const sk = ed25519.utils.randomPrivateKey();
  const pk = ed25519.getPublicKey(sk);
  const sig = ed25519.sign(intent, sk);
  const flipped = new Uint8Array(sig);
  flipped[63] ^= 1;
  const empty = { balance: 0, owner: "", nfts: new Map(), lots: new Map(), records: new Map() };
  const issued = apply(empty, "issue", 100, token, recipient, data);
  const paid = apply(issued.state, "transfer", 40, token, recipient, data);
  const over = apply(issued.state, "transfer", 101, token, recipient, data);
  const minted = apply(empty, "nft", 1, token, recipient, data);
  const blankNft = apply(empty, "nft", 1, new Uint8Array(32), recipient, data);
  const lot = apply(empty, "sft", 100, token, new Uint8Array(32), data);
  const moved = apply(lot.state, "sft", 40, token, recipient, data);
  const short = apply(lot.state, "sft", 101, token, recipient, data);
  const anchored = apply(empty, "data", 0, token, recipient, data);
  const blankData = apply(empty, "data", 0, token, recipient, new Uint8Array(32));
  const unknown = apply(empty, "burn", 1, token, recipient, data);
  const sourceOk = [
    'assert(keyOf(secret) == keyHash, "pq rejected")',
    'assert(ed25519Verify<32>(intent, sig, pk), "Ed25519 rejected")',
    'pad(32, "sft")',
    'nfts.insert',
    'lots.insert',
    'records.insert',
    'keyHash = disclose(nextKeyPublic)',
    'assert(nextKeyPublic != pad(32, ""), "next key")',
    'assert(nextKeyPublic != keyHash, "reused key")',
  ].every((part) => source.includes(part));
  const effectsOk = issued.ok && issued.state.balance === 100
    && paid.ok && paid.state.balance === 60
    && over.reason === "balance"
    && minted.ok && minted.state.nfts.get(bytesToHex(token)) === bytesToHex(recipient)
    && blankNft.reason === "token"
    && lot.ok && lot.state.lots.get(bytesToHex(token)) === 100
    && moved.ok && moved.state.lots.get(bytesToHex(token)) === 60
    && short.reason === "lot"
    && anchored.ok
    && blankData.reason === "data"
    && unknown.reason === "op";
  const rawIntent = keccak_256(new Uint8Array([
    ...pad("qvitrn-hybrid-1"),
    ...chain,
    ...contractId,
    ...asset,
    ...token,
    ...previous,
    ...recipient,
    ...data,
    ...pad("sft"),
    ...amountWord,
    ...nonce,
    ...new Uint8Array(32),
  ]));
  const rawMatches = bytesToHex(raw) === bytesToHex(registered) && bytesToHex(rawIntent) === bytesToHex(intent);
  const cryptoOk = bytesToHex(registered) !== bytesToHex(wrong)
    && bytesToHex(intent) !== bytesToHex(otherChain)
    && ed25519.verify(sig, intent, pk) === true
    && ed25519.verify(flipped, intent, pk) === false
    && rawMatches;
  const compiled = /spendProverBytes: (\d+)/.exec(stamp);
  const proverBytes = compiled ? Number(compiled[1]) : 0;
  const allowed = sourceOk && effectsOk && cryptoOk && proverBytes > 0;
  return {
    allowedClaim: allowed
      ? "Compact enforces a Keccak-256 preimage and an Ed25519 signature before a fungible, NFT, semi-fungible, or data change."
      : "",
    refusedClaim: "Pretzel or ML-DSA-65 is verified in this transition.",
    pretzelVerified: false,
    mlDsaVerifiedInCircuit: false,
    proofExecuted: false,
    proverBytes,
    sourceOk,
    effectsOk,
    cryptoOk,
    rawKeccakMatchesCircuit: rawMatches,
    keyHash: bytesToHex(registered),
    intent: bytesToHex(intent),
  };
}
