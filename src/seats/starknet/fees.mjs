/**
 * Fee cap for one Starknet write. Pure.
 * The bound is the most the account can be charged with these resource bounds and a zero tip.
 */

/**
 * @param {{ l1_gas?: { max_amount: bigint | number | string, max_price_per_unit: bigint | number | string }, l2_gas?: { max_amount: bigint | number | string, max_price_per_unit: bigint | number | string }, l1_data_gas?: { max_amount: bigint | number | string, max_price_per_unit: bigint | number | string } }} bounds
 */
export function maxFeeFromBounds(bounds) {
  let total = 0n;
  for (const name of ["l1_gas", "l2_gas", "l1_data_gas"]) {
    const entry = /** @type {Record<string, {max_amount: bigint | number | string, max_price_per_unit: bigint | number | string} | undefined> | null | undefined} */ (bounds)?.[name];
    if (!entry) continue;
    total += BigInt(entry.max_amount) * BigInt(entry.max_price_per_unit);
  }
  return total;
}

/**
 * @param {bigint} boundFri
 * @param {bigint} capFri
 */
export function withinCap(boundFri, capFri) {
  return boundFri > 0n && boundFri <= capFri;
}
