/**
 * Move testnet HBAR from a saved payer file to an address.
 *   node scripts/e2e/fund-hbar.mjs <payer.json> <toEvm> <hbar>
 * Prints the transaction hash only.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { JsonRpcProvider, Wallet, parseEther } = require("ethers");
const payer = JSON.parse(readFileSync(process.argv[2], "utf8"));
const to = process.argv[3];
const hbar = process.argv[4];
const rpc = new JsonRpcProvider("https://testnet.hashio.io/api", 296, { staticNetwork: true });
const wallet = new Wallet(payer.privateKey, rpc);
const sent = await wallet.sendTransaction({ to, value: parseEther(hbar) });
console.log(sent.hash);
const receipt = await sent.wait();
console.log(receipt?.status === 1 ? "SUCCESS" : "FAILED");
