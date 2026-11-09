/** Desk helper: fund a fresh EVM alias with HBAR (+ optional QVUSD). Operator key from env only. */
import { createRequire } from "node:module";
const require = createRequire(new URL("../../package.json", import.meta.url));
const sdk = require("@hiero-ledger/sdk");
const [evm, hbar = "2", qv = "0"] = process.argv.slice(2);
const op = (process.env.HEDERA_OPERATOR_KEY ?? process.env.HEDERA_TESTNET_PRIVATE_KEY ?? "").replace(/^0x/, "");
const client = sdk.Client.forTestnet().setOperator("0.0.10015230", sdk.PrivateKey.fromStringECDSA(op));
const to = sdk.AccountId.fromEvmAddress(0, 0, evm);
const tx = new sdk.TransferTransaction().addHbarTransfer("0.0.10015230", new sdk.Hbar(-Number(hbar))).addHbarTransfer(to, new sdk.Hbar(Number(hbar)));
if (Number(qv) > 0) tx.addTokenTransfer("0.0.11345194", "0.0.10015230", -Number(qv)).addTokenTransfer("0.0.11345194", to, Number(qv));
const res = await tx.setTransactionMemo("qvitrn/e2e fund").execute(client);
const rc = await res.getReceipt(client);
console.log(rc.status.toString(), res.transactionId.toString());
process.exit(0);
