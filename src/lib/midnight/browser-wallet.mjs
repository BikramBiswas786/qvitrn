// @ts-nocheck
/**
 * Preview account from a 24-word phrase.
 * Path m/44'/2400'/0'/0/0, NightExternal. The address payload is SHA-256 of the BIP-340 public key,
 * then Bech32m as mn_addr_preview. No ledger wasm. The phrase is not stored and is not sent anywhere.
 */
import { bech32m } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { schnorr } from "@noble/curves/secp256k1.js";

async function addressOfPhrase(phrase) {
  const { HDWallet, Roles } = await import("@midnightntwrk/wallet-sdk/hd");
  const { mnemonicToSeedSync } = await import("@scure/bip39");
  const opened = HDWallet.fromSeed(mnemonicToSeedSync(phrase));
  if (opened.type !== "seedOk") throw new Error("This phrase could not start a wallet. Nothing was saved.");
  const derived = opened.hdWallet.selectAccount(0).selectRole(Roles.NightExternal).deriveKeyAt(0);
  opened.hdWallet.clear();
  if (derived.type !== "keyDerived") throw new Error("The unshielded key could not be derived. Nothing was saved.");
  const payload = sha256(schnorr.getPublicKey(derived.key));
  return bech32m.encode("mn_addr_preview", bech32m.toWords(payload), false);
}

export async function createPreviewWallet() {
  const { generateMnemonicWords, joinMnemonicWords } = await import("@midnightntwrk/wallet-sdk/hd");
  const phrase = joinMnemonicWords(generateMnemonicWords());
  return { phrase, address: await addressOfPhrase(phrase) };
}

/** Derive the Preview address. The phrase is not returned and is not sent anywhere. */
export async function accountFromPhrase(phrase) {
  const { validateMnemonic } = await import("@scure/bip39");
  const { wordlist } = await import("@scure/bip39/wordlists/english.js");
  const cleaned = String(phrase || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (cleaned.length !== 24) throw new Error("A Preview account phrase is 24 words. Nothing was opened.");
  const joined = cleaned.join(" ");
  if (!validateMnemonic(joined, wordlist)) throw new Error("Those words are not a BIP-39 phrase. Nothing was opened.");
  return { address: await addressOfPhrase(joined) };
}
