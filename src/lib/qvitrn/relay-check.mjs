/**
 * Hedera seat relay rules for a user-signed QVUSD transfer. TESTNET ONLY.
 * Returns a problem sentence, or "" when the transaction may be relayed.
 */
const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;
export const RELAY_MAX_FEE_TINYBAR = 200_000_000n; // 2 HBAR, same as prepareTransfer
export const RELAY_MAX_AMOUNT = 2;

/**
 * @typedef {{ toString(): string }} Named
 * @typedef {{ tokenId?: Named, accountId?: Named, amount?: number | { toNumber(): number }, isApproved?: boolean }} TokenLeg
 * @typedef {{ hbarTransfers?: unknown, nftTransfers?: unknown, _tokenTransfers?: TokenLeg[], transactionId?: { accountId?: Named } | null, maxTransactionFee?: { toTinybars(): Named } | null }} TransferShape
 */

/** @param {TokenLeg["amount"]} amount @returns {number | null} */
function legAmount(amount) {
  if (typeof amount === "number") return amount;
  if (amount && typeof amount === "object" && typeof amount.toNumber === "function") return amount.toNumber();
  return null;
}

/** @param {unknown} value @returns {number} */
function sizeOf(value) {
  if (!value) return 0;
  if (Array.isArray(value)) return value.length;
  const size = /** @type {{ size?: unknown }} */ (value).size;
  return typeof size === "number" ? size : 0;
}

/**
 * @param {unknown} input a decoded @hiero-ledger/sdk Transaction
 * @param {{ TransferTransaction: Function, tokenId: string, operatorId: string }} opts
 */
export function relayTransferProblem(input, { TransferTransaction, tokenId, operatorId }) {
  if (!(input instanceof TransferTransaction)) return "Only a token transfer can be relayed on this route.";
  const tx = /** @type {TransferShape} */ (input);
  if (sizeOf(tx.hbarTransfers) > 0) return "This route moves QVUSD only. The transaction also moves HBAR.";
  if (sizeOf(tx.nftTransfers) > 0) return "This route moves QVUSD only. The transaction also moves an NFT.";
  const legs = tx._tokenTransfers ?? [];
  if (legs.length !== 2) return "The transaction is not a two-sided token transfer.";
  const amounts = legs.map((leg) => ({ token: leg.tokenId?.toString() ?? "", account: leg.accountId?.toString() ?? "", amount: legAmount(leg.amount), approval: Boolean(leg.isApproved) }));
  if (amounts.some((leg) => leg.token !== tokenId || leg.amount === null || !ACCOUNT.test(leg.account))) return "Only QVUSD can move on this route.";
  if (amounts.some((leg) => leg.approval)) return "Allowance (approved) transfers are not relayed.";
  /** @type {{ account: string, amount: number }[]} */
  const priced = amounts.map((leg) => ({ account: leg.account, amount: leg.amount ?? 0 }));
  const debit = priced.find((leg) => leg.amount < 0);
  const credit = priced.find((leg) => leg.amount > 0);
  if (!debit || !credit || debit.amount + credit.amount !== 0) return "The two legs do not balance.";
  if (Math.abs(debit.amount) > RELAY_MAX_AMOUNT) return "Amount is 1 to 2 QVUSD (testnet prices stay at 1 or 2).";
  const payer = tx.transactionId?.accountId?.toString() ?? "";
  if (payer !== debit.account) return "The payer is not the account sending the token.";
  if (payer === operatorId || debit.account === operatorId) return "The operator does not sign a user transfer on this route.";
  const fee = tx.maxTransactionFee ? BigInt(tx.maxTransactionFee.toTinybars().toString()) : 0n;
  if (fee > RELAY_MAX_FEE_TINYBAR) return "The transaction fee cap is above 2 HBAR.";
  return "";
}
