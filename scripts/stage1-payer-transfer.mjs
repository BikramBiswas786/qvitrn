// One payer-signed QVUSD transfer, then a 2-of-2 supply key.
// Refuses to run unless STAGE1_EXECUTE=1. Does not print private keys.
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import {
  AccountId,
  Client,
  Hbar,
  KeyList,
  PrivateKey,
  TokenId,
  TokenMintTransaction,
  TokenUpdateTransaction,
  TopicId,
  TopicMessageSubmitTransaction,
  TransferTransaction,
} from "@hiero-ledger/sdk";

if (process.env.STAGE1_EXECUTE !== "1") {
  console.error("refusing");
  process.exit(1);
}

const operatorHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "");
const payerHex = (process.env.PAYER_KEY ?? "").replace(/^0x/, "");
if (!/^[0-9a-fA-F]{64}$/.test(operatorHex) || !/^[0-9a-fA-F]{64}$/.test(payerHex)) {
  console.error("missing keys");
  process.exit(1);
}

const TOKEN = "0.0.11345194";
const TOPIC = "0.0.11345042";
const PAYER = "0.0.10729772";
const RECEIVER = "0.0.10728892";
const message = `q-vitrn/transfer@1\n${PAYER}\n1\nstage1-payer`;

function personalHash(text) {
  const body = new TextEncoder().encode(text);
  const prefix = new TextEncoder().encode(`\u0019Ethereum Signed Message:\n${body.length}`);
  const joined = new Uint8Array(prefix.length + body.length);
  joined.set(prefix, 0);
  joined.set(body, prefix.length);
  return keccak_256(joined);
}

const payerKey = PrivateKey.fromStringECDSA(payerHex);
const operatorKey = PrivateKey.fromStringECDSA(operatorHex);
const signed = secp256k1.sign(personalHash(message), Buffer.from(payerHex, "hex"));
const recovered = secp256k1.Signature.fromCompact(signed.toCompactRawBytes())
  .addRecoveryBit(signed.recovery)
  .recoverPublicKey(personalHash(message))
  .toRawBytes(false);
const recoveredAddress = Buffer.from(keccak_256(recovered.slice(1)).slice(-20)).toString("hex");
const mirror = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${PAYER}`);
const account = await mirror.json();
const onChain = secp256k1.ProjectivePoint.fromHex(account.key.key).toRawBytes(false);
const onChainAddress = Buffer.from(keccak_256(onChain.slice(1)).slice(-20)).toString("hex");
if (recoveredAddress !== onChainAddress) {
  console.error("payer signature does not match the mirror key");
  process.exit(1);
}

const payerClient = Client.forTestnet();
payerClient.setOperator(AccountId.fromString(PAYER), payerKey);
payerClient.setMaxTransactionFee(new Hbar(2));
let transferId = "";
try {
  const moved = await new TransferTransaction()
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(PAYER), -1)
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(RECEIVER), 1)
    .execute(payerClient);
  const movedReceipt = await moved.getReceipt(payerClient);
  if (movedReceipt.status.toString() !== "SUCCESS") {
    console.error("transfer", movedReceipt.status.toString());
    process.exit(1);
  }
  transferId = moved.transactionId.toString();
} finally {
  payerClient.close();
}

const operatorClient = Client.forTestnet();
operatorClient.setOperator(AccountId.fromString("0.0.10015230"), operatorKey);
operatorClient.setMaxTransactionFee(new Hbar(5));
let keyUpdate = "not-run";
let mintAlone = "not-run";
try {
  const list = new KeyList([operatorKey.publicKey, payerKey.publicKey], 2);
  const update = await new TokenUpdateTransaction()
    .setTokenId(TokenId.fromString(TOKEN))
    .setAdminKey(list)
    .setSupplyKey(list)
    .freezeWith(operatorClient);
  const updateSigned = await update.sign(payerKey);
  const updateTx = await updateSigned.execute(operatorClient);
  const updateReceipt = await updateTx.getReceipt(operatorClient);
  keyUpdate = updateReceipt.status.toString();
  if (keyUpdate !== "SUCCESS") {
    console.error("key update", keyUpdate);
    process.exit(1);
  }
  try {
    const minted = await new TokenMintTransaction().setTokenId(TokenId.fromString(TOKEN)).setAmount(1).execute(operatorClient);
    const mintReceipt = await minted.getReceipt(operatorClient);
    mintAlone = mintReceipt.status.toString();
  } catch (err) {
    mintAlone = err instanceof Error ? err.message.slice(0, 180) : "mint failed";
  }
  const note = JSON.stringify({
    v: "q-vitrn/stage@2",
    stage: 1,
    path: "payer-transfer",
    token: TOKEN,
    from: PAYER,
    to: RECEIVER,
    amount: 1,
    transfer: transferId,
    minted: false,
    supplyKey: "2-of-2",
    adminKey: "2-of-2",
    mintAlone,
    kms: false,
  });
  const anchored = await new TopicMessageSubmitTransaction()
    .setTopicId(TopicId.fromString(TOPIC))
    .setMessage(note)
    .execute(operatorClient);
  const anchorReceipt = await anchored.getReceipt(operatorClient);
  console.log(
    JSON.stringify({
      transferId,
      recoveredAddress,
      keyUpdate,
      mintAlone,
      sequence: anchorReceipt.topicSequenceNumber?.toString() ?? null,
      anchor: anchored.transactionId.toString(),
      bytes: Buffer.byteLength(note),
    }),
  );
} finally {
  operatorClient.close();
}
