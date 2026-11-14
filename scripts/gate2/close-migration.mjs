import { createRequire } from "node:module"; import { readFileSync, writeFileSync } from "node:fs";
const require = createRequire("/workspace/qvitrn/package.json"); const sdk = require("@hiero-ledger/sdk");
const G = JSON.parse(readFileSync("deployed.json", "utf8"));
const raw = process.env.HEDERA_TESTNET_PRIVATE_KEY.replace(/^0x/, ""); const key = raw.length > 64 ? raw.slice(-64) : raw;
const c = sdk.Client.forTestnet().setOperator("0.0.10015230", sdk.PrivateKey.fromStringECDSA(key));
const tx = await new sdk.ContractExecuteTransaction().setContractId(G.id).setGas(80_000).setFunction("closeMigration").setTransactionMemo("qvitrn/gate-migrate@2 close").execute(c);
const rc = await tx.getReceipt(c); const out = { tx: tx.transactionId.toString(), status: rc.status.toString() }; console.log(out);
writeFileSync("close-migration.json", JSON.stringify(out)); process.exit(0);
