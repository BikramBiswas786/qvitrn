/**
 * Deploy PQFaucet (additive). HEDERA_OPERATOR_KEY (env only) deploys and is the first guardian and the desk.
 * SOLC_PATH may point at a solc 0.8.28 package outside the repo. Prints ids; no keys are written.
 * Guardians: operator 0.0.10015230, owner test wallets 0.0.11353312 and 0.0.11353344; 2 of 3.
 * Per claim: 0.5 HBAR, 10 QVUSD to the wallet, 50 QVUSD credit backing into PQSpendGate, 2 HBAR desk gas rebate; 150 claims a day.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { ContractFactory, Contract, JsonRpcProvider, Wallet } = require("ethers");
const solc = createRequire(process.env.SOLC_PATH ?? new URL("../../package.json", import.meta.url))("solc");
const raw = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
const key = raw.length > 64 ? raw.slice(-64) : raw;
if (!/^[0-9a-fA-F]{64}$/.test(key)) throw new Error("HEDERA_OPERATOR_KEY is missing.");
const src = readFileSync(new URL("../../contracts/PQFaucet.sol", import.meta.url), "utf8");
const out = JSON.parse(solc.compile(JSON.stringify({ language: "Solidity", sources: { "PQFaucet.sol": { content: src } }, settings: { evmVersion: "paris", optimizer: { enabled: true, runs: 200 }, outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } } })));
const errs = (out.errors ?? []).filter((e) => e.severity === "error");
if (errs.length) throw new Error(errs.map((e) => e.formattedMessage).join("\n"));
const c = out.contracts["PQFaucet.sol"].PQFaucet;
const TOKEN = "0x" + (11345194).toString(16).padStart(40, "0");
// The gate's own EVM address. HTS refuses the long-zero form of a contract created from an EVM account (INVALID_ALIAS_KEY).
const GATE = "0x2fe108246ebff690629837415473e39294914e61";
const guardians = ["0x620b69e63699edf397146d1306e38fc9f289f981", "0xe05b27daacb0a787a2b4b16c5adaac3b93121d36", "0xbd28cc18f4beeaa4da484d3d3a153871f2887649"];
const wallet = new Wallet(key, new JsonRpcProvider("https://testnet.hashio.io/api", 296, { staticNetwork: true }));
const d = await new ContractFactory(c.abi, "0x" + c.evm.bytecode.object, wallet).deploy(TOKEN, GATE, guardians, 2, guardians[0], 50_000_000n, 10n, 50n, 150n, 200_000_000n, { gasLimit: 3_000_000 });
const rc = await d.deploymentTransaction().wait();
const evm = (await d.getAddress()).toLowerCase();
const a = await (await new Contract(evm, c.abi, wallet).associate({ gasLimit: 1_000_000 })).wait();
console.log(JSON.stringify({ evm, deployTx: rc.hash, associateTx: a.hash }));
process.exit(0);
