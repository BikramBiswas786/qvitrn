import {
  AccountId,
  Client,
  Hbar,
  PrivateKey,
  TokenAssociateTransaction,
  TokenCreateTransaction,
  TokenType,
} from "@hiero-ledger/sdk";

const operatorId = process.env.HEDERA_OPERATOR_ID;
const operatorKeyHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "");
const payees = (process.env.QVUSD_PAYEES ?? "")
  .split(",")
  .map((part) => part.trim())
  .filter(Boolean)
  .map((part) => {
    const [id, key, kind] = part.split(":");
    return { id, key: key.replace(/^0x/, ""), kind };
  });

if (!operatorId || !operatorKeyHex || payees.length === 0) {
  console.error("missing operator or payees");
  process.exit(1);
}

function keyFrom(kind, hex) {
  return kind === "ed25519" ? PrivateKey.fromStringED25519(hex) : PrivateKey.fromStringECDSA(hex);
}

const operatorKey = keyFrom("ecdsa", operatorKeyHex);
const client = Client.forTestnet();
client.setOperator(AccountId.fromString(operatorId), operatorKey);

const created = await new TokenCreateTransaction()
  .setTokenName("QVITRN Micro USD")
  .setTokenSymbol("QVUSD")
  .setTokenType(TokenType.FungibleCommon)
  .setDecimals(0)
  .setInitialSupply(0)
  .setTreasuryAccountId(AccountId.fromString(operatorId))
  .setSupplyKey(operatorKey)
  .setAdminKey(operatorKey)
  .setTokenMemo("q-vitrn/hts@1 integer micro-USD")
  .setMaxTransactionFee(new Hbar(20))
  .freezeWith(client);
const signedCreate = await created.sign(operatorKey);
const createResponse = await signedCreate.execute(client);
const createReceipt = await createResponse.getReceipt(client);
const tokenId = createReceipt.tokenId?.toString() ?? "";
if (createReceipt.status.toString() !== "SUCCESS" || !tokenId) {
  console.error("token create failed", createReceipt.status.toString());
  process.exit(1);
}

const associations = [];
for (const payee of payees) {
  const payeeKey = keyFrom(payee.kind, payee.key);
  const tx = await new TokenAssociateTransaction()
    .setAccountId(AccountId.fromString(payee.id))
    .setTokenIds([tokenId])
    .setMaxTransactionFee(new Hbar(5))
    .freezeWith(client);
  const signed = await tx.sign(payeeKey);
  const response = await signed.execute(client);
  const receipt = await response.getReceipt(client);
  associations.push({
    account: payee.id,
    status: receipt.status.toString(),
    transactionId: response.transactionId.toString(),
  });
  if (receipt.status.toString() !== "SUCCESS") {
    console.error(JSON.stringify({ tokenId, associations }));
    process.exit(1);
  }
}

console.log(
  JSON.stringify({
    tokenId,
    createTx: createResponse.transactionId.toString(),
    createStatus: createReceipt.status.toString(),
    associations,
  }),
);
client.close();
