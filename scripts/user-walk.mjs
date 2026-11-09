/**
 * User-side walk for one testnet account.
 * Keys stay in the environment. This file does not contain them.
 *
 * USER_KEY signs the claim and the 1 QVUSD payment.
 * The account is 0.0.11353312 unless USER_ID is set.
 */
import { createRequire } from "node:module";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { secp256k1 } from "@noble/curves/secp256k1.js";

const requireSdk = createRequire(new URL("../package.json", import.meta.url));
const { JsonRpcProvider, Wallet, Contract, Interface } = requireSdk("ethers");
const { ml_dsa65 } = requireSdk("@noble/post-quantum/ml-dsa.js");

const USER = process.env.USER_ID || "0.0.11353312";
const USER_EVM = (process.env.USER_EVM || "0xe05b27daacb0a787a2b4b16c5adaac3b93121d36").toLowerCase();
const OPERATOR = "0.0.10015230";
const OPERATOR_EVM = "0x620b69e63699edf397146d1306e38fc9f289f981";
const TOKEN = "0.0.11345194";
const CONTRACT = process.env.PASS_CONTRACT_EVM || "0xA0987647c54A89731831C0F2b2c6c132C7F697D4";
const AMOUNT = 10_000;
const PAY = 1;

function keyFrom(name) {
  const raw = (process.env[name] ?? "").replace(/^0x/, "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) throw new Error(`${name} is missing.`);
  return raw;
}

function entityAddress(id) {
  const [shard, realm, num] = id.split(".").map((part) => BigInt(part));
  const out = Buffer.alloc(20);
  out.writeUInt32BE(Number(shard), 0);
  out.writeUInt32BE(Number(realm >> 32n), 4);
  out.writeUInt32BE(Number(realm & 0xffffffffn), 8);
  out.writeUInt32BE(Number(num >> 32n), 12);
  out.writeUInt32BE(Number(num & 0xffffffffn), 16);
  return "0x" + out.toString("hex");
}

function utf8(value) {
  return new TextEncoder().encode(value);
}

async function tokenBalance(accountId) {
  const res = await fetch(
    `https://testnet.mirrornode.hedera.com/api/v1/accounts/${accountId}/tokens?token.id=${TOKEN}&limit=1`,
  );
  const body = await res.json();
  return body.tokens?.[0]?.balance ?? 0;
}

async function waitBalance(accountId, pred, tries = 15) {
  let last = await tokenBalance(accountId);
  for (let i = 0; i < tries; i += 1) {
    if (pred(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 2000));
    last = await tokenBalance(accountId);
  }
  return last;
}

function personalSign(message, privateKeyHex) {
  const body = utf8(message);
  const prefix = utf8(`\u0019Ethereum Signed Message:\n${body.length}`);
  const hash = keccak_256(Buffer.concat([prefix, body]));
  const sig = secp256k1.sign(hash, Buffer.from(privateKeyHex, "hex"), { prehash: false });
  const compact = sig.toCompactRawBytes();
  const bit = sig.recovery ?? 0;
  const out = Buffer.concat([compact, Buffer.from([bit + 27])]);
  return "0x" + out.toString("hex");
}

const userKey = keyFrom("USER_KEY");
const provider = new JsonRpcProvider("https://testnet.hashio.io/api");
const wallet = new Wallet(userKey, provider);
const from = (await wallet.getAddress()).toLowerCase();
if (from !== USER_EVM) throw new Error(`Key address ${from} is not ${USER_EVM}`);

const passAbi = ["function claim(bytes32 sigHash) returns (int64)"];
const pass = new Contract(CONTRACT, passAbi, wallet);
const before = await tokenBalance(USER);
console.log("before", before, "signer", from);

const seed = crypto.getRandomValues(new Uint8Array(32));
const keys = ml_dsa65.keygen(seed);
const message = `q-vitrn/pass@1\n${USER}\n${USER_EVM}\n${AMOUNT}`;
const signature = ml_dsa65.sign(utf8(message), keys.secretKey);
if (!ml_dsa65.verify(signature, utf8(message), keys.publicKey)) throw new Error("lattice verify failed");
const sigHash = "0x" + Buffer.from(keccak_256(signature)).toString("hex");

let claimStatus = "skipped";
let claimHash = "";
if (before >= AMOUNT) {
  claimStatus = "already-funded";
} else {
  try {
    const tx = await pass.claim(sigHash, { gasLimit: 1_500_000 });
    const receipt = await tx.wait();
    claimStatus = receipt.status === 1 ? "SUCCESS" : "REVERT";
    claimHash = tx.hash;
  } catch (error) {
    claimStatus = String(error?.shortMessage ?? error?.message ?? error).slice(0, 220);
    claimHash = error?.receipt?.hash ?? "";
  }
}
console.log("claim", claimStatus, claimHash);
const afterClaim = await waitBalance(USER, (value) => value >= before + AMOUNT || value >= AMOUNT);
console.log("after-claim", afterClaim);

const hts = new Interface(["function transferToken(address,address,address,int64) returns (int64)"]);
const data = hts.encodeFunctionData("transferToken", [
  entityAddress(TOKEN),
  from,
  OPERATOR_EVM,
  PAY,
]);
console.log("transfer-selector", data.slice(0, 10));
let payStatus = "not-sent";
let payHash = "";
const beforePay = afterClaim;
try {
  const tx = await wallet.sendTransaction({ to: "0x0000000000000000000000000000000000000167", data, gasLimit: 400_000 });
  const receipt = await tx.wait();
  payStatus = receipt.status === 1 ? "SUCCESS" : "REVERT";
  payHash = tx.hash;
} catch (error) {
  payStatus = String(error?.shortMessage ?? error?.message ?? error).slice(0, 220);
  payHash = error?.receipt?.hash ?? "";
}
console.log("pay", payStatus, payHash);
const afterPay = await waitBalance(USER, (value) => value === beforePay - PAY);
console.log("after-pay", afterPay, "operator", await tokenBalance(OPERATOR));

const payMessage = `q-vitrn/transfer@1\n${USER}\n10000\nuserwalk1`;
const payerSignatureHex = personalSign(payMessage, userKey);
console.log("payer-sig-bytes", (payerSignatureHex.length - 2) / 2);

const result = {
  user: USER,
  evm: from,
  before,
  claimStatus,
  claimHash,
  afterClaim,
  payStatus,
  payHash,
  afterPay,
  sigHash,
  transferSelector: data.slice(0, 10),
};
console.log(JSON.stringify(result));
