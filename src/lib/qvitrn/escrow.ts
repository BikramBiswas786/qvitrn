import { TOKEN_ID } from "./constants";

export function escrowRefusal(): { executed: false; detail: string } {
  return {
    executed: false,
    detail:
      "No 2-of-3 escrow account is configured. ScheduleCreate is not sent. Accounts 0.0.11132255 and 0.0.11132266 are not used.",
  };
}

export async function buildUnsentRefund(input: {
  escrowAccount: string;
  clientAccount: string;
  amount: number;
}): Promise<{ executed: false; built: boolean; detail: string }> {
  const refusal = escrowRefusal();
  if (!process.env.HEDERA_ESCROW_ID) return { ...refusal, built: false };
  if (input.escrowAccount !== process.env.HEDERA_ESCROW_ID) {
    return { executed: false, built: false, detail: "The escrow id does not match HEDERA_ESCROW_ID." };
  }
  const sdk = await import("@hiero-ledger/sdk");
  const refund = new sdk.TransferTransaction()
    .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(input.escrowAccount), -input.amount)
    .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(input.clientAccount), input.amount);
  new sdk.ScheduleCreateTransaction().setScheduledTransaction(refund).setWaitForExpiry(true);
  return {
    executed: false,
    built: true,
    detail: "The refund schedule was built in memory and not submitted.",
  };
}
