/**
 * Call plan for the Q-VITRN data-NFT contract.
 * This does not deploy a contract and does not talk to a wallet.
 * A color is wallet-visible only after mintPublicColor or mintShieldedColor
 * returns a transaction on a deployed Preview address.
 * The plaintext file is never a circuit input.
 */

export const STAR_PER_TNIGHT = 1_000_000;
export const CONTRACT_ADDRESS = null;

export function askStars(price) {
  const whole = Number(price);
  if (whole !== 1 && whole !== 2 && whole !== 3) {
    throw new Error("The ask is 1, 2, or 3 tNIGHT. Nothing was priced.");
  }
  return whole * STAR_PER_TNIGHT;
}

export function listPlan(id, price, seller) {
  return {
    circuit: "listForSale",
    id,
    price: Number(price),
    stars: askStars(price),
    seller,
    paysSellerOn: "claim",
  };
}

export function buyPlan(id, price) {
  const stars = askStars(price);
  return {
    circuit: "buy",
    id,
    stars,
    effect: "receiveUnshielded(nativeToken(), stars)",
    rotatesOwner: true,
    walletVisibleWithoutColorMint: false,
  };
}

export function claimPlan(id, price, seller) {
  return {
    circuit: "claim",
    id,
    stars: askStars(price),
    seller,
    effect: "sendUnshielded(nativeToken(), stars, seller)",
  };
}

/**
 * @param {number} mode
 * @param {{ cellPosted?: boolean }} [opts]
 */
export function colorOutcome(mode, opts = {}) {
  const id = Number(mode);
  const cellPosted = Boolean(opts.cellPosted);
  if (id === 2 || id === 3) {
    const circuit = id === 2 ? "mintPublicColor" : "mintShieldedColor";
    if (!CONTRACT_ADDRESS) {
      return {
        circuit,
        walletVisible: false,
        ciphertextOnLedger: false,
        plaintextOnLedger: false,
        sentence: `The ${circuit} call did not run. No Preview contract address is recorded, so Lace will not show a color. The plaintext file is not on the ledger.`,
      };
    }
    return {
      circuit,
      walletVisible: false,
      ciphertextOnLedger: false,
      plaintextOnLedger: false,
      sentence: `Contract ${CONTRACT_ADDRESS} is recorded. ${circuit} still has to be signed in Lace before a color exists. The plaintext file is not on the ledger.`,
    };
  }
  if (id === 1 && cellPosted) {
    return {
      circuit: "bindCell",
      walletVisible: false,
      ciphertextOnLedger: true,
      plaintextOnLedger: false,
      sentence: "Ciphertext was sent for a data cell. That cell is the ledger object. The plaintext file and the 32-word phrase are not on the ledger.",
    };
  }
  if (id === 1) {
    return {
      circuit: null,
      walletVisible: false,
      ciphertextOnLedger: false,
      plaintextOnLedger: false,
      sentence: "Hybrid stores a chunk root only. Ciphertext is not on the ledger until you post a cell. The plaintext file is not on the ledger.",
    };
  }
  return {
    circuit: null,
    walletVisible: false,
    ciphertextOnLedger: false,
    plaintextOnLedger: false,
    sentence: "This hold is a commitment. It is not a Lace color. The plaintext file is not on the ledger.",
  };
}
