/**
 * A Preview wallet created in this browser.
 * 24 words, BIP39, Midnight coin type 2400, NightExternal role, index 0.
 * Import the same phrase into Lace or 1AM to connect. This file does not submit a transaction.
 */
export async function createPreviewWallet() {
  const { generateMnemonicWords, joinMnemonicWords, HDWallet, Roles } = await import("@midnightntwrk/wallet-sdk/hd");
  const { mnemonicToSeedSync } = await import("@scure/bip39");
  const { addressFromKey, signatureVerifyingKey, signingKeyFromBip340 } = await import("@midnightntwrk/ledger-v9");
  const { UnshieldedAddress, MidnightBech32m } = await import("@midnightntwrk/wallet-sdk/address-format");
  const words = generateMnemonicWords();
  const phrase = joinMnemonicWords(words);
  const seed = mnemonicToSeedSync(phrase);
  const opened = HDWallet.fromSeed(seed);
  if (opened.type !== "seedOk") throw new Error("This phrase could not start a wallet. Nothing was saved.");
  const derived = opened.hdWallet.selectAccount(0).selectRole(Roles.NightExternal).deriveKeyAt(0);
  opened.hdWallet.clear();
  if (derived.type !== "keyDerived") throw new Error("The unshielded key could not be derived. Nothing was saved.");
  const verifying = signatureVerifyingKey(signingKeyFromBip340(derived.key));
  const hex = addressFromKey(verifying);
  const address = MidnightBech32m.encode("preview", new UnshieldedAddress(Buffer.from(hex, "hex"))).toString();
  return { phrase, address };
}
