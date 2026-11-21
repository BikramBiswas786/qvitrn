/** One seat, one chain. Person 1 = Midnight, Person 2 = Starknet, Person 3 = Hedera. */

export const CHAINS = /** @type {const} */ (["midnight", "starknet", "hedera"]);

/** @typedef {"midnight" | "starknet" | "hedera"} RailChain */
/** @typedef {"1" | "2" | "3"} SeatId */

export const SEAT_BY_CHAIN = {
  midnight: /** @type {SeatId} */ ("1"),
  starknet: /** @type {SeatId} */ ("2"),
  hedera: /** @type {SeatId} */ ("3"),
};

export const CHAIN_BY_SEAT = {
  1: /** @type {RailChain} */ ("midnight"),
  2: /** @type {RailChain} */ ("starknet"),
  3: /** @type {RailChain} */ ("hedera"),
};

/** @param {unknown} value */
export function asChain(value) {
  const text = String(value || "").trim().toLowerCase();
  if (text === "1" || text === "person 1") return "midnight";
  if (text === "2" || text === "person 2") return "starknet";
  if (text === "3" || text === "person 3") return "hedera";
  if (text === "midnight" || text === "starknet" || text === "hedera") return text;
  return "";
}

/** @param {unknown} value */
export function asSeatId(value) {
  const chain = asChain(value);
  return chain ? SEAT_BY_CHAIN[chain] : "";
}

/**
 * @param {unknown} seat
 * @param {unknown} chain
 */
export function seatMatchesChain(seat, chain) {
  const wanted = asChain(chain);
  const got = asChain(seat);
  return Boolean(wanted && got && wanted === got);
}

/** @param {RailChain} chain */
export function networkName(chain) {
  if (chain === "midnight") return "Midnight Preview";
  if (chain === "starknet") return "Starknet Sepolia";
  return "Hedera testnet";
}

/** @param {RailChain} chain */
export function personName(chain) {
  if (chain === "midnight") return "Person 1";
  if (chain === "starknet") return "Person 2";
  return "Person 3";
}
