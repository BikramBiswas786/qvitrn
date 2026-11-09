// Plain JS shared by the browser, the server routes and the Node E2E scripts.
// Onboarding (one click: Hedera account + starter HBAR + QVUSD + lattice key bind)
// and the PQ spend gate (one ML-DSA-65 authorization per service payment).
import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import gate from "../../../public/papers/spend-gate.json" with { type: "json" };
import faucet from "../../../public/papers/faucet.json" with { type: "json" };

export const ONBOARD_SCHEMA = "q-vitrn/onboard@1";
export const SPEND_SCHEMA = "q-vitrn/spend@1";
export const GATE_ID = gate.contractId;
export const GATE_EVM = gate.contractEvm.toLowerCase();
export const ONBOARD_TOPIC_ID = gate.onboardTopic;
/** Earlier side topics (still read for receipts, per-IP and daily counts). */
export const LEGACY_ONBOARD_TOPICS = gate.legacyTopics ?? [];
/** PQSpendGate v1 (deprecated, readable): users bound there are migrated into v2 once. */
export const GATE_V1_ID = gate.legacy?.[0]?.contractId ?? "";
export const GATE_V1_EVM = (gate.legacy?.[0]?.contractEvm ?? "").toLowerCase();
export const GATE_MAX_PER_SPEND = gate.maxPerSpend;
export const GATE_MAX_PER_DAY = gate.maxPerDay;
/** PQFaucet: the contract that holds and pays the starter HBAR and QVUSD (one claim per address). */
export const FAUCET_ID = faucet.contractId;
export const FAUCET_EVM = faucet.contractEvm.toLowerCase();
export const FAUCET_GUARDIANS = faucet.guardians;
export const FAUCET_THRESHOLD = faucet.threshold;
export const FAUCET_CLAIMS_PER_DAY = faucet.claimsPerDay;
export const FAUCET_DESKS = faucet.desks;
/** PQFaucet v1 (paused, empty): wallets that claimed there must not claim again from v2. */
export const FAUCET_V1_EVM = faucet.migratedFrom.contractEvm.toLowerCase();
export const FAUCET_V1_ID = faucet.migratedFrom.contractId;
export const TOKEN_EVM = "0x" + (11345194).toString(16).padStart(40, "0");
/** HBAR sent for the wallet's own gas. A full 24-service run used about 0.05 HBAR of it (E2E 9 Nov), but an EVM transfer needs gas limit x gas price (about 0.16 HBAR at 120k gas, up to twice that with a wallet fee buffer) up front, so 0.25 was too little. */
export const ONBOARD_HBAR = 0.5;
/** QVUSD sent to the wallet itself (for pages that pay straight from the wallet). */
export const ONBOARD_QVUSD = 10;
/** QVUSD credited inside the gate (pays services with one lattice signature, no gas). */
export const ONBOARD_CREDIT = 50;

/** @param {string} hex */
export function strip0x(hex) {
  return String(hex).replace(/^0x/, "").toLowerCase();
}

/** keccak256 of bytes, lowercase hex without 0x. @param {Uint8Array} bytes */
export function keccakHex(bytes) {
  return bytesToHex(keccak_256(bytes));
}

/** bytes32 service id. @param {string} service */
export function serviceId(service) {
  return keccakHex(utf8ToBytes(`q-vitrn/service/${service}`));
}

/** @param {{ evm: string, nonce: string, pkKeccak: string }} input */
export function onboardMessage(input) {
  return [ONBOARD_SCHEMA, `evm=${strip0x(input.evm)}`, `nonce=${input.nonce}`, `pk=${strip0x(input.pkKeccak)}`, "network=testnet"].join("\n");
}

/** @param {{ evm: string, service: string, amount: number, nonce: number | bigint, request: string }} input */
export function spendMessage(input) {
  return [
    SPEND_SCHEMA,
    `gate=${GATE_EVM.slice(2)}`,
    `evm=${strip0x(input.evm)}`,
    `service=${input.service}`,
    `amount=${input.amount}`,
    `nonce=${input.nonce}`,
    `request=${strip0x(input.request)}`,
  ].join("\n");
}

/** @param {string} signature */
function selector(signature) {
  return keccakHex(utf8ToBytes(signature)).slice(0, 8);
}

/** @param {string | bigint | number} value */
function word(value) {
  if (typeof value === "string") return strip0x(value).padStart(64, "0");
  return BigInt(value).toString(16).padStart(64, "0");
}

export const SELECTORS = {
  deskBind: selector("deskBind(address,bytes32)"),
  onboard: selector("onboard(address,bytes32,uint256)"),
  onboard2: selector("onboard(address,bytes32,uint256,bytes32)"),
  credit2: selector("credit(address,uint256,bytes32)"),
  migrate: selector("migrate(address[],bytes32[],uint256[],uint64[])"),
  migrated: selector("migrated(address)"),
  migrationOpen: selector("migrationOpen()"),
  spare: selector("spare()"),
  totalCredit: selector("totalCredit()"),
  toTreasury: selector("toTreasury(uint256)"),
  creditOf: selector("creditOf(address)"),
  withdraw: selector("withdraw(uint256)"),
  bindKey: selector("bindKey(bytes32)"),
  spend: selector("spend(address,uint256,bytes32,bytes32,uint64)"),
  pqKeyOf: selector("pqKeyOf(address)"),
  nonceOf: selector("nonceOf(address)"),
  spentToday: selector("spentToday(address)"),
  approve: selector("approve(address,uint256)"),
  allowance: selector("allowance(address,address)"),
  balanceOf: selector("balanceOf(address)"),
  faucetClaim: selector("claim(address,bytes32)"),
  faucetClaimed: selector("claimed(address)"),
  faucetPaused: selector("paused()"),
  faucetTotalClaims: selector("totalClaims()"),
  faucetClaimsToday: selector("claimsToday()"),
  faucetCurrentDay: selector("currentDay()"),
  faucetHbarPerClaim: selector("hbarPerClaim()"),
  faucetDeskRebate: selector("deskRebate()"),
  faucetQvusdToWallet: selector("qvusdToWallet()"),
  faucetQvusdToGate: selector("qvusdToGate()"),
  faucetClaimsPerDay: selector("claimsPerDay()"),
  faucetFundGate: selector("fundGate(uint256,bytes32)"),
  faucetPayOut: selector("payOut(address,uint256,bytes32)"),
  faucetUsedRef: selector("usedRef(bytes32)"),
  faucetGateToday: selector("gateToday()"),
  faucetPayoutToday: selector("payoutToday()"),
  faucetTotalToGate: selector("totalToGate()"),
  faucetTotalPaidOut: selector("totalPaidOut()"),
};

/** PQFaucet.claim(user, keccak256(ML-DSA-65 public key)). @param {string} user @param {string} pkKeccak */
export function faucetClaimCalldata(user, pkKeccak) {
  return "0x" + SELECTORS.faucetClaim + word(user) + word(pkKeccak);
}

/** fundGate(amount, ref): QVUSD from the faucet into PQSpendGate, once per ref. @param {number} amount @param {string} ref */
export function faucetFundGateCalldata(amount, ref) {
  return "0x" + SELECTORS.faucetFundGate + BigInt(amount).toString(16).padStart(64, "0") + word(ref);
}

/** payOut(to, amount, ref): a small QVUSD payout from the faucet, once per ref. @param {string} to @param {number} amount @param {string} ref */
export function faucetPayOutCalldata(to, amount, ref) {
  return "0x" + SELECTORS.faucetPayOut + word(to) + BigInt(amount).toString(16).padStart(64, "0") + word(ref);
}

/** @param {string} user */
export function faucetClaimedCalldata(user) {
  return "0x" + SELECTORS.faucetClaimed + word(user);
}

/** @param {string} user @param {string} pkKeccak */
export function deskBindCalldata(user, pkKeccak) {
  return "0x" + SELECTORS.deskBind + word(user) + word(pkKeccak);
}

/** @param {{ user: string, amount: number, service: string, authHash: string, nonce: number | bigint }} input */
export function spendCalldata(input) {
  return "0x" + SELECTORS.spend + word(input.user) + word(input.amount) + word(serviceId(input.service)) + word(input.authHash) + word(input.nonce);
}

/** @param {string} user @param {string} pkKeccak @param {number} amount */
export function gateOnboardCalldata(user, pkKeccak, amount) {
  return "0x" + SELECTORS.onboard + word(user) + word(pkKeccak) + word(amount);
}

/** User escape hatch: take back unspent credit. @param {number} amount */
export function withdrawCalldata(amount) {
  return "0x" + SELECTORS.withdraw + word(amount);
}

/** @param {"pqKeyOf" | "nonceOf" | "spentToday" | "creditOf"} name @param {string} user */
export function gateReadCalldata(name, user) {
  return "0x" + SELECTORS[name] + word(user);
}

/** @param {string} owner */
export function allowanceCalldata(owner) {
  return "0x" + SELECTORS.allowance + word(owner) + word(GATE_EVM);
}

/** @param {string} owner */
export function balanceCalldata(owner) {
  return "0x" + SELECTORS.balanceOf + word(owner);
}

/** Decode a revert payload Error(string) when present. @param {string} data */
export function revertReason(data) {
  const hex = strip0x(data ?? "");
  if (!hex.startsWith("08c379a0") || hex.length < 8 + 128) return "";
  const len = Number.parseInt(hex.slice(8 + 64, 8 + 128), 16);
  const body = hex.slice(8 + 128, 8 + 128 + len * 2);
  let out = "";
  for (let i = 0; i < body.length; i += 2) out += String.fromCharCode(Number.parseInt(body.slice(i, i + 2), 16));
  return out;
}

/** Plain-language text for a gate revert reason. @param {string} reason */
export function explainGateRevert(reason) {
  const map = {
    desk: "Only the desk can call this.",
    unbound: "This wallet has no lattice key bound yet. Run step 2 first.",
    bound: "A lattice key is already bound to this wallet.",
    cap: `A single payment is capped at ${GATE_MAX_PER_SPEND} QVUSD.`,
    nonce: "That payment number was already used. Refresh and try again.",
    replay: "That exact authorization was already used.",
    day: `Daily limit reached (${GATE_MAX_PER_DAY} QVUSD per wallet per day).`,
    hts: "The token transfer inside the gate failed.",
    credit: "Not enough service credit left. Top up on /start.",
    backing: "The gate does not hold enough QVUSD to back this credit. The desk tops it up first.",
    claimed: "This wallet already took its one starter claim from the faucet.",
    paused: "The faucet is paused by a guardian. Wallets already set up keep working.",
    hbar: "The faucet contract is out of HBAR. A guardian has to refill it.",
    input: "The faucet refused the address or key hash.",
    "hts-user": "The faucet could not send QVUSD to this wallet (token association).",
    "hts-gate": "The faucet could not move the credit backing into the gate.",
    "hbar-send": "The faucet could not send HBAR to this wallet.",
    ref: "The faucet already paid this reference once (refund, top-up or payout). Nothing was sent twice.",
    "gate-call": "That gate top-up is above the faucet's per-call ceiling.",
    "gate-day": "The faucet reached its daily ceiling for refunds and gate top-ups. A guardian can raise it with 2 of 3.",
    "payout-call": "That payout is above the faucet's per-call ceiling (5 QVUSD).",
    "payout-day": "The faucet reached its daily payout ceiling. Try tomorrow.",
    "hts-pay": "The faucet could not send QVUSD to that account (token association).",
  };
  return /** @type {Record<string, string>} */ (map)[reason] ?? (reason ? `The contract refused: ${reason}.` : "The contract refused.");
}

/** PQSpendGate2.onboard(user, pkHash, amount, ref): bind (if new) and credit once per ref.
 * @param {string} user @param {string} pkKeccak @param {number} amount @param {string} ref */
export function gate2OnboardCalldata(user, pkKeccak, amount, ref) {
  return "0x" + SELECTORS.onboard2 + word(user) + word(pkKeccak) + word(amount) + word(ref);
}

/** PQSpendGate2.credit(user, amount, ref): a backed credit, once per ref (refunds).
 * @param {string} user @param {number} amount @param {string} ref */
export function gate2CreditCalldata(user, amount, ref) {
  return "0x" + SELECTORS.credit2 + word(user) + word(amount) + word(ref);
}

/** PQSpendGate2.migrate for v1 users (key hash, credit, nonce read from v1).
 * @param {{ user: string; pkKeccak: string; credit: number; nonce: number }[]} rows */
export function gate2MigrateCalldata(rows) {
  const n = rows.length;
  const head = 4 * 32;
  const len = 32 + 32 * n;
  /** @param {(string | bigint)[]} vals */
  const arr = (vals) => word(n) + vals.map((v) => word(v)).join("");
  return (
    "0x" + SELECTORS.migrate + word(head) + word(head + len) + word(head + 2 * len) + word(head + 3 * len) +
    arr(rows.map((r) => r.user)) + arr(rows.map((r) => r.pkKeccak)) + arr(rows.map((r) => BigInt(r.credit))) + arr(rows.map((r) => BigInt(r.nonce)))
  );
}
