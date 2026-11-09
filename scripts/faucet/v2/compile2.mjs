import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const solc = createRequire("/workspace/e2e/solc/package.json")("solc");
const src = readFileSync("/workspace/qvitrn/contracts/PQFaucet2.sol", "utf8");
const out = JSON.parse(solc.compile(JSON.stringify({ language: "Solidity", sources: { "PQFaucet2.sol": { content: src } }, settings: { evmVersion: "paris", viaIR: true, optimizer: { enabled: true, runs: 200 }, outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } } })));
for (const e of out.errors ?? []) console.log(e.severity, e.formattedMessage);
const c = out.contracts["PQFaucet2.sol"].PQFaucet2;
writeFileSync("/workspace/faucet/PQFaucet2.json", JSON.stringify({ abi: c.abi, bytecode: c.evm.bytecode.object }));
console.log("bytes", c.evm.bytecode.object.length / 2, solc.version());
