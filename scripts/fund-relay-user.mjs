// Send 1 QVUSD from operator to 0.0.11353344 so Stage 7 prepare/submit can succeed.
import { AccountId, Client, Hbar, PrivateKey, TokenId, TransferTransaction } from "@hiero-ledger/sdk";
const OPERATOR = "0.0.10015230";
const USER = "0.0.11353344";
const TOKEN = "0.0.11345194";
const hex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
const key = PrivateKey.fromStringECDSA(hex);
const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), key);
client.setMaxTransactionFee(new Hbar(5));
try {
  const tx = await new TransferTransaction()
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(OPERATOR), -1)
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(USER), 1)
    .execute(client);
  const receipt = await tx.getReceipt(client);
  console.log(JSON.stringify({ ok: receipt.status.toString()==="SUCCESS", status: receipt.status.toString(), id: tx.transactionId.toString() }));
} catch (e) {
  console.error(JSON.stringify({ ok:false, detail:String(e?.message||e).slice(0,300) }));
  process.exit(1);
} finally { client.close(); }
