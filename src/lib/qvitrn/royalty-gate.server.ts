import { OPERATOR_ID, TOPIC_ID, TOKEN_ID } from "./constants";
import {
  ROYALTY_GATE_HONESTY,
  ROYALTY_GATE_SCHEMA,
  ROYALTY_GATE_CHECKPOINT_SCHEMA,
  checkpointCanonical,
  checkpointHashOf,
  royaltyGateCanonical,
  verifyRoyaltyGateSig,
  type RoyaltyCheckpoint,
  type RoyaltyGatePayment,
} from "./royalty-gate";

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

export async function anchorRoyaltyCheckpoint(input: {
  checkpoint: RoyaltyCheckpoint;
  signatureHex: string;
  pkHex: string;
}): Promise<
  | { ok: true; checkpointHash: string; topicSequence: string; topicTx: string; honesty: string }
  | { ok: false; detail: string }
> {
  if (!operatorKeyHex()) return { ok: false, detail: "Operator key not loaded." };
  const paymentProbe: RoyaltyGatePayment = {
    v: ROYALTY_GATE_SCHEMA,
    checkpointHash: checkpointHashOf(input.checkpoint),
    beneficiary: OPERATOR_ID,
    amount: 0,
    tokenId: TOKEN_ID,
    nonce: "probe",
  };
  // Verify checkpoint itself signed
  const { utf8 } = await import("./bytes");
  const { fromHex } = await import("./bytes");
  const { verifyMlDsa65 } = await import("./mldsa");
  const { ML_DSA_65 } = await import("./constants");
  const msg = utf8(checkpointCanonical(input.checkpoint));
  const sig = fromHex(input.signatureHex.replace(/^0x/, "").toLowerCase());
  const pk = fromHex(input.pkHex.replace(/^0x/, "").toLowerCase());
  if (sig.length !== ML_DSA_65.signatureBytes || pk.length !== ML_DSA_65.publicKeyBytes) {
    return { ok: false, detail: "ML-DSA-65 sizes required for checkpoint." };
  }
  if (!verifyMlDsa65(sig, msg, pk)) return { ok: false, detail: "Checkpoint ML-DSA-65 verify failed." };
  void paymentProbe;

  const note = {
    v: ROYALTY_GATE_CHECKPOINT_SCHEMA,
    ...input.checkpoint,
    checkpointHash: checkpointHashOf(input.checkpoint),
    honesty: "w13-checkpoint-prototype-no-tvl",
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
        checkpointHash: note.checkpointHash,
        topicSequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : "",
        topicTx: submit.transactionId.toString(),
        honesty: ROYALTY_GATE_HONESTY,
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

export async function payRoyaltyBehindCheckpoint(input: {
  checkpoint: RoyaltyCheckpoint;
  checkpointSequence: string;
  beneficiary: string;
  amount: number;
  nonce: string;
  signatureHex: string;
  pkHex: string;
}): Promise<
  | {
      ok: true;
      topicSequence: string;
      topicTx: string;
      transferTx: string;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!operatorKeyHex()) return { ok: false, detail: "Operator key not loaded." };
  if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 3) {
    return { ok: false, detail: "Prototype caps amount at 1–3 QVUSD (tiny; no TVL)." };
  }
  const payment: RoyaltyGatePayment = {
    v: ROYALTY_GATE_SCHEMA,
    checkpointHash: checkpointHashOf(input.checkpoint),
    beneficiary: input.beneficiary,
    amount: input.amount,
    tokenId: TOKEN_ID,
    nonce: input.nonce,
  };
  if (!verifyRoyaltyGateSig({ payment, signatureHex: input.signatureHex, pkHex: input.pkHex })) {
    return { ok: false, detail: "Royalty payment ML-DSA-65 verify failed." };
  }
  try {
    return await withOperatorClient(async (sdk, client) => {
      // Tiny operator → beneficiary transfer (prototype faucet path; no locked TVL)
      const xfer = await new sdk.TransferTransaction()
        .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(OPERATOR_ID), -input.amount)
        .addTokenTransfer(
          sdk.TokenId.fromString(TOKEN_ID),
          sdk.AccountId.fromString(input.beneficiary),
          input.amount,
        )
        .execute(client as never);
      await xfer.getReceipt(client as never);

      const note = {
        v: ROYALTY_GATE_SCHEMA,
        checkpointHash: payment.checkpointHash,
        checkpointSequence: input.checkpointSequence,
        beneficiary: input.beneficiary,
        amount: input.amount,
        nonce: input.nonce,
        honesty: "w13-royalty-gated-by-checkpoint-prototype-no-tvl",
        canonicalHash: royaltyGateCanonical(payment).length,
      };
      const submit = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(JSON.stringify({ ...note, paymentHash: royaltyGateCanonical(payment).slice(0, 0) + checkpointHashOf(input.checkpoint) }))
        .execute(client as never);
      const receipt = await submit.getReceipt(client as never);
      return {
        ok: true as const,
        topicSequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : "",
        topicTx: submit.transactionId.toString(),
        transferTx: xfer.transactionId.toString(),
        honesty: ROYALTY_GATE_HONESTY,
        detail: `W13 prototype: paid ${input.amount} QVUSD after checkpoint seq ${input.checkpointSequence}. No real TVL.`,
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}
