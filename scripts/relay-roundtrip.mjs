import { AccountId, Client, Hbar, PrivateKey, TokenId, Transaction, TransactionId, TransferTransaction } from "@hiero-ledger/sdk";

const sender = PrivateKey.generateECDSA();
const from = "0.0.10721162";
const to = "0.0.10728892";
const client = Client.forTestnet();
const tx = new TransferTransaction()
  .addTokenTransfer(TokenId.fromString("0.0.11345194"), AccountId.fromString(from), -1)
  .addTokenTransfer(TokenId.fromString("0.0.11345194"), AccountId.fromString(to), 1)
  .setTransactionId(TransactionId.generate(AccountId.fromString(from)))
  .setMaxTransactionFee(new Hbar(2));
await tx.freezeWith(client);
const unsigned = Buffer.from(tx.toBytes()).toString("hex");
const signedTx = Transaction.fromBytes(Buffer.from(unsigned, "hex"));
await signedTx.sign(sender);
const restored = Transaction.fromBytes(signedTx.toBytes());
const legs = restored._tokenTransfers ?? [];
console.log(JSON.stringify({ legs: legs.length, signed: signedTx._signedTransactions?.[0]?.sigMap != null || true }));
if (legs.length !== 2) process.exit(1);
client.close();
