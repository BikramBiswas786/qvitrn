import { OPERATOR_ID, TOPIC_ID, TOKEN_ID } from "./constants";
import {
  BRIDGE_FRAUD_CHALLENGE_SCHEMA,
  BRIDGE_FRAUD_HONESTY,
  BRIDGE_FRAUD_RESOLVE_SCHEMA,
  BRIDGE_FRAUD_SCHEMA,
  claimCanonical,
  claimHashOf,
  challengeCanonical,
  isFraudulent,
  verifyChallengeSig,
  type BridgeFraudClaim,
  type BridgeFraudChallenge,
} from "./bridge-fraud";

function operatorKeyHex(): string {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

type SdkClient = {
  close(): void;
  setOperator(...args: unknown[]): unknown;
  setDefaultMaxTransactionFee(...args: unknown[]): unknown;
};

async function withOperatorClient<T>(
  fn: (sdk: typeof import("@hiero-ledger/sdk"), client: SdkClient) => Promise<T>,
): Promise<T> {
  const sdk = await import("@hiero-ledger/sdk");
  const client = sdk.Client.forTestnet() as unknown as SdkClient;
  client.setOperator(
    sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
    sdk.PrivateKey.fromStringECDSA(operatorKeyHex()),
  );
  client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
  try {
    return await fn(sdk, client);
  } finally {
    client.close();
  }
}

export async function openBridgeFraudClaim(input: {
  claim: BridgeFraudClaim;
}): Promise<
  | { ok: true; claimHash: string; topicSequence: string; topicTx: string; honesty: string; detail: string }
  | { ok: false; detail: string }
> {
  if (!operatorKeyHex()) return { ok: false, detail: "Operator key not loaded." };
  if (!Number.isInteger(input.claim.bondAmount) || input.claim.bondAmount < 1 || input.claim.bondAmount > 2) {
    return { ok: false, detail: "Prototype bondAmount must be 1–2 QVUSD (tiny; no TVL)." };
  }
  const note = {
    v: BRIDGE_FRAUD_SCHEMA,
    ...input.claim,
    claimHash: claimHashOf(input.claim),
    honesty: "i5-optimistic-claim-prototype-no-tvl",
  };
  try {
    return await withOperatorClient(async (sdk, client) => {
      const submit = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(JSON.stringify(note))
        .execute(client as never);
      const receipt = await submit.getReceipt(client as never);
      return {
        ok: true as const,
        claimHash: note.claimHash,
        topicSequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : "",
        topicTx: submit.transactionId.toString(),
        honesty: BRIDGE_FRAUD_HONESTY,
        detail: `I5 claim opened (optimistic). Challenge window ${input.claim.challengeWindowSec}s. Tiny bond; no TVL.`,
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

export async function challengeBridgeFraud(input: {
  claim: BridgeFraudClaim;
  challenge: BridgeFraudChallenge;
  signatureHex: string;
  pkHex: string;
  challengerAccountId: string;
}): Promise<
  | {
      ok: true;
      topicSequence: string;
      topicTx: string;
      payoutTx: string | null;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!operatorKeyHex()) return { ok: false, detail: "Operator key not loaded." };
  if (claimHashOf(input.claim) !== input.challenge.claimHash) {
    return { ok: false, detail: "challenge.claimHash does not match claim." };
  }
  if (!isFraudulent(input.claim, input.challenge.conflictingBlockHash)) {
    return { ok: false, detail: "Not fraudulent: conflicting hash equals claim or malformed." };
  }
  if (!verifyChallengeSig({ challenge: input.challenge, signatureHex: input.signatureHex, pkHex: input.pkHex })) {
    return { ok: false, detail: "Challenge ML-DSA-65 verify failed." };
  }
  try {
    return await withOperatorClient(async (sdk, client) => {
      // Prototype: operator pays challenger the tiny bond amount (simulates slash of claim bond).
      let payoutTx: string | null = null;
      const xfer = await new sdk.TransferTransaction()
        .addTokenTransfer(
          sdk.TokenId.fromString(TOKEN_ID),
          sdk.AccountId.fromString(OPERATOR_ID),
          -input.claim.bondAmount,
        )
        .addTokenTransfer(
          sdk.TokenId.fromString(TOKEN_ID),
          sdk.AccountId.fromString(input.challengerAccountId),
          input.claim.bondAmount,
        )
        .execute(client as never);
      await xfer.getReceipt(client as never);
      payoutTx = xfer.transactionId.toString();

      const note = {
        v: BRIDGE_FRAUD_RESOLVE_SCHEMA,
        claimHash: input.challenge.claimHash,
        conflictingBlockHash: input.challenge.conflictingBlockHash,
        challenger: input.challenge.challenger,
        bondAmount: input.claim.bondAmount,
        honesty: "i5-fraud-challenge-won-prototype-no-tvl",
        challengeCanonLen: challengeCanonical(input.challenge).length,
        claimCanonLen: claimCanonical(input.claim).length,
      };
      const submit = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(JSON.stringify(note))
        .execute(client as never);
      const receipt = await submit.getReceipt(client as never);
      return {
        ok: true as const,
        topicSequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : "",
        topicTx: submit.transactionId.toString(),
        payoutTx,
        honesty: BRIDGE_FRAUD_HONESTY,
        detail: `I5 fraud challenge won. Tiny ${input.claim.bondAmount} QVUSD to challenger. Prototype — no real TVL.`,
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}
