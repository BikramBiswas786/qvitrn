/**
 * QHT — hybrid data-token interface on Midnight.
 * Other apps call these circuit names and domain strings. Do not rename them.
 * Preview only. Not an MIP. Not mainnet. The file and the phrase stay off the ledger.
 *
 * Holder witness: sha256("qv:dnft:owner-secret:v1:" || phrase).
 * This is not the QHT-PQ-1 owner. It is not password hardening.
 * Do not reuse a wallet seed. The hybrid standard rejects a word phrase as an owner key.
 * The contract stores persistentHash([pad(32, "qv:dnft:owner:v1"), witness]).
 * That second hash is computed inside the circuit, not here.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

/** Earlier Preview deployment. Modes 0–3, list, claim-style buy, transfer. buy does not collect tNIGHT. */
export const QHT_RECORDS_ADDRESS = "77d6ab31f9eedf4163914e13045d08327272f7b5c05c63a019e8956364a51b17";

/** Paid QHT. buy calls receiveUnshielded. claimPayment pays the recorded seller. Deployed empty. */
export const QHT_PREVIEW_ADDRESS = "671410eb82d1d8b5207972c0f8831dda380be6b61bb287d56ff93bd040d07006";

export const QHT = {
  name: "QHT",
  version: "1",
  network: "preview",
  language: "0.28.0",
  ledger: 9,
  compiler: "0.36.1",
  contractAddress: QHT_PREVIEW_ADDRESS,
  recordsAddress: QHT_RECORDS_ADDRESS,
  deployTx: "e68fca3db5da473045cea34c6354556bac3f9288fd3d799f87b705e3138377ee",
  deployBlock: 347683,
  indexer: "https://indexer.preview.midnight.network/api/v4/graphql",
  domains: {
    ownerTag: "qv:dnft:owner:v1",
    ownerSecret: "qv:dnft:owner-secret:v1:",
    file: "qv:dnft:file:v1:",
    color: "qv:dnft:color:v1",
    shield: "qv:dnft:shield:v1",
  },
  /** Circuits other apps call on QHT_PREVIEW_ADDRESS. */
  circuits: ["mint", "mintPublicColor", "mintShieldedColor", "listForSale", "delist", "buy", "claimPayment", "transfer"],
  /** buy on QHT_RECORDS_ADDRESS does not collect tNIGHT. buy on QHT_PREVIEW_ADDRESS does. */
  paidCircuits: ["buy", "claimPayment"],
  asks: [1, 2, 3],
  starPerNight: 1_000_000,
};

/** 32-byte Compact witness. The phrase is not returned. */
export function holderWitness(phrase) {
  const words = String(phrase || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length !== 32) throw new Error("The holder phrase is 32 words. Nothing was derived.");
  const prefix = new TextEncoder().encode(QHT.domains.ownerSecret);
  const body = new TextEncoder().encode(words.join(" "));
  const input = new Uint8Array(prefix.length + body.length);
  input.set(prefix);
  input.set(body, prefix.length);
  const witness = sha256(input);
  return { witness, witnessHex: bytesToHex(witness) };
}
