import { OPERATOR_ID, TOKEN_ID } from "./constants";

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;
const SCHEDULE = /^0\.0\.[1-9][0-9]{0,9}$/;

type TokenLeg = {
  tokenId?: { toString(): string };
  accountId?: { toString(): string };
  amount?: { toNumber?: () => number } | number;
};

function legAmount(amount: TokenLeg["amount"]): number | null {
  if (typeof amount === "number") return amount;
  if (amount && typeof amount.toNumber === "function") return amount.toNumber();
  return null;
}

export async function prepareTransfer(input: { from: string; to: string; amount: number }): Promise<
  | { ok: true; transactionHex: string; from: string; to: string; amount: number; tokenId: string; detail: string }
  | { ok: false; detail: string }
> {
  if (!ACCOUNT.test(input.from) || !ACCOUNT.test(input.to)) return { ok: false, detail: "Account id looks like 0.0.123." };
  if (input.from === input.to) return { ok: false, detail: "The sender and the receiver are the same account." };
  if (input.from === OPERATOR_ID) return { ok: false, detail: "The operator does not sign a user transfer on this route." };
  if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 2) {
    return { ok: false, detail: "Amount is 1 to 2 QVUSD (testnet prices stay at 1 or 2)." };
  }
  const sdk = await import("@hiero-ledger/sdk");
  const client = sdk.Client.forTestnet();
  try {
    const tx = new sdk.TransferTransaction()
      .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(input.from), -input.amount)
      .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(input.to), input.amount)
      .setTransactionId(sdk.TransactionId.generate(sdk.AccountId.fromString(input.from)))
      .setMaxTransactionFee(new sdk.Hbar(2));
    await tx.freezeWith(client);
    return {
      ok: true,
      transactionHex: Buffer.from(tx.toBytes()).toString("hex"),
      from: input.from,
      to: input.to,
      amount: input.amount,
      tokenId: TOKEN_ID,
      detail: "Sign these bytes in the wallet that holds the sender key. This route does not have that key.",
    };
  } catch {
    return { ok: false, detail: "The transfer could not be frozen." };
  } finally {
    client.close();
  }
}

export async function submitSigned(transactionHex: string): Promise<
  | { ok: true; transactionId: string; status: string }
  | { ok: false; detail: string }
> {
  if (!/^[0-9a-fA-F]+$/.test(transactionHex) || transactionHex.length < 64 || transactionHex.length > 20000) {
    return { ok: false, detail: "The transaction hex is not usable." };
  }
  const sdk = await import("@hiero-ledger/sdk");
  let tx: InstanceType<typeof sdk.Transaction>;
  try {
    tx = sdk.Transaction.fromBytes(Buffer.from(transactionHex, "hex"));
  } catch {
    return { ok: false, detail: "Those bytes are not a Hedera transaction." };
  }
  const legs = (tx as { _tokenTransfers?: TokenLeg[] })._tokenTransfers ?? [];
  if (legs.length !== 2) return { ok: false, detail: "The transaction is not a two-sided token transfer." };
  const amounts = legs.map((leg) => ({
    token: leg.tokenId?.toString() ?? "",
    account: leg.accountId?.toString() ?? "",
    amount: legAmount(leg.amount),
  }));
  if (amounts.some((leg) => leg.token !== TOKEN_ID || leg.amount === null || !ACCOUNT.test(leg.account))) {
    return { ok: false, detail: "Only QVUSD can move on this route." };
  }
  const debit = amounts.find((leg) => (leg.amount ?? 0) < 0);
  const credit = amounts.find((leg) => (leg.amount ?? 0) > 0);
  if (!debit || !credit || debit.amount === null || credit.amount === null || debit.amount + credit.amount !== 0) {
    return { ok: false, detail: "The two legs do not balance." };
  }
  if (Math.abs(debit.amount) > 2) return { ok: false, detail: "Amount is 1 to 2 QVUSD (testnet prices stay at 1 or 2)." };
  const payer = tx.transactionId?.accountId?.toString() ?? "";
  if (payer !== debit.account) return { ok: false, detail: "The payer is not the account sending the token." };
  if (payer === OPERATOR_ID) return { ok: false, detail: "The operator does not sign a user transfer on this route." };
  const client = sdk.Client.forTestnet();
  try {
    const submitted = await tx.execute(client);
    const receipt = await submitted.getReceipt(client);
    const status = receipt.status.toString();
    if (status !== "SUCCESS") return { ok: false, detail: status };
    return { ok: true, transactionId: submitted.transactionId.toString(), status };
  } catch (err) {
    const message = err instanceof Error ? err.message : "The network rejected the transaction.";
    return { ok: false, detail: message.slice(0, 280) };
  } finally {
    client.close();
  }
}

export async function prepareScheduleSign(input: { scheduleId: string; payer: string }): Promise<
  | { ok: true; scheduleId: string; payer: string; transactionHex: string; detail: string }
  | { ok: false; detail: string }
> {
  if (!SCHEDULE.test(input.scheduleId)) return { ok: false, detail: "Schedule id looks like 0.0.123." };
  if (!ACCOUNT.test(input.payer)) return { ok: false, detail: "Account id looks like 0.0.123." };
  if (input.payer === OPERATOR_ID) return { ok: false, detail: "The operator does not submit the outside ScheduleSign." };
  const sdk = await import("@hiero-ledger/sdk");
  const client = sdk.Client.forTestnet();
  try {
    const tx = new sdk.ScheduleSignTransaction()
      .setScheduleId(sdk.ScheduleId.fromString(input.scheduleId))
      .setTransactionId(sdk.TransactionId.generate(sdk.AccountId.fromString(input.payer)))
      .setMaxTransactionFee(new sdk.Hbar(2));
    await tx.freezeWith(client);
    return {
      ok: true,
      scheduleId: input.scheduleId,
      payer: input.payer,
      transactionHex: Buffer.from(tx.toBytes()).toString("hex"),
      detail: "Sign these ScheduleSign bytes with the outside account. The operator already signed the scheduled release.",
    };
  } catch {
    return { ok: false, detail: "The ScheduleSign could not be frozen." };
  } finally {
    client.close();
  }
}

export async function submitScheduleSign(transactionHex: string): Promise<
  | { ok: true; transactionId: string; status: string; scheduleId?: string }
  | { ok: false; detail: string }
> {
  if (!/^[0-9a-fA-F]+$/.test(transactionHex) || transactionHex.length < 64 || transactionHex.length > 20000) {
    return { ok: false, detail: "The transaction hex is not usable." };
  }
  const sdk = await import("@hiero-ledger/sdk");
  let tx: InstanceType<typeof sdk.Transaction>;
  try {
    tx = sdk.Transaction.fromBytes(Buffer.from(transactionHex, "hex"));
  } catch {
    return { ok: false, detail: "Those bytes are not a Hedera transaction." };
  }
  if (!(tx instanceof sdk.ScheduleSignTransaction)) {
    return { ok: false, detail: "Only a ScheduleSign is accepted on this path." };
  }
  const payer = tx.transactionId?.accountId?.toString() ?? "";
  if (!ACCOUNT.test(payer) || payer === OPERATOR_ID) {
    return { ok: false, detail: "The ScheduleSign payer must be the outside account." };
  }
  const scheduleId = (tx as { scheduleId?: { toString(): string } }).scheduleId?.toString();
  const client = sdk.Client.forTestnet();
  try {
    const submitted = await tx.execute(client);
    const receipt = await submitted.getReceipt(client);
    const status = receipt.status.toString();
    if (status !== "SUCCESS") return { ok: false, detail: status };
    return { ok: true, transactionId: submitted.transactionId.toString(), status, scheduleId };
  } catch (err) {
    const message = err instanceof Error ? err.message : "The network rejected the transaction.";
    return { ok: false, detail: message.slice(0, 280) };
  } finally {
    client.close();
  }
}
