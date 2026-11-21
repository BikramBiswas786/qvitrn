import { asChain, seatMatchesChain } from "./ids.mjs";

/** @param {{ dryRun?: boolean, confirm?: string }} body */
export function isLiveRequested(body) {
  if (body?.dryRun === true) return false;
  return body?.confirm === "testnet-move";
}

export function isProductionEnv() {
  return process.env.VERCEL_ENV === "production" || (!process.env.VERCEL_ENV && process.env.NODE_ENV === "production");
}

export function cookieKeyMissingInProduction() {
  return isProductionEnv() && !process.env.ACTION_GUARD_COOKIE_KEY;
}

/**
 * @param {string} expected
 * @param {{ chain?: string, seat?: string, [key: string]: unknown }} body
 * @returns {{ status: number, detail: string } | null}
 */
export function rejectMismatchedSeat(expected, body) {
  const chain = asChain(expected);
  if (!chain) return { status: 400, detail: "Pick Midnight, Starknet, or Hedera." };
  if (body?.chain && asChain(body.chain) !== chain) {
    return { status: 403, detail: `This ${chain} desk does not write ${asChain(body.chain) || "another chain"}.` };
  }
  if (body?.seat && !seatMatchesChain(body.seat, chain)) {
    return { status: 403, detail: `Seat ${body.seat} does not match the ${chain} desk.` };
  }
  return null;
}
