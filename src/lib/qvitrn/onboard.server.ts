/**
 * One-click onboarding and the PQ spend gate, server side.
 *
 * Onboard: a brand-new wallet proves control of its EVM address (personal_sign over a
 * desk nonce) and of a fresh ML-DSA-65 key (the same message, lattice-signed). The desk
 * then sends starter HBAR and QVUSD to the EVM alias (Hedera auto-creates the account,
 * auto-association takes the token), binds keccak256(pk) in PQSpendGate, and anchors a
 * receipt on the side topic. Idempotent per address.
 *
 * Spend: the browser lattice-signs one payment line; the desk checks it against the bound
 * key hash and calls PQSpendGate.spend. The EVM cannot verify ML-DSA; the desk does.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { fromHex, toHex, utf8 } from "./bytes";
import { ML_DSA_65, OPERATOR_ID, TOKEN_ID } from "./constants";
import { verifyMlDsa65 } from "./mldsa";
import { recoverPersonalSign } from "./payer";
import { BACKUP_DESK_ID, backupDeskConfigured, deskClient, deskHealth, deskReady, deskSecret, KEY_FAILED, markOperatorDown, primaryDesk, withDesk } from "./desk.server";
import { checkNonce, clientIp, countRecentTopicSchema, issueNonce, rateLimit, rateLimitRelease, sharedGet, sharedSet } from "./rate-limit.server";
import {
  FAUCET_CLAIMS_PER_DAY,
  FAUCET_EVM,
  FAUCET_ID,
  FAUCET_V1_EVM,
  faucetClaimCalldata,
  faucetClaimedCalldata,
  faucetFundGateCalldata,
  faucetPayOutCalldata,
  SELECTORS,
  gate2CreditCalldata,
  gate2MigrateCalldata,
  gate2OnboardCalldata,
  GATE_V1_EVM,
  LEGACY_ONBOARD_TOPICS,
  explainGateRevert,
  GATE_EVM,
  GATE_ID,
  GATE_MAX_PER_SPEND,
  gateReadCalldata,
  keccakHex,
  ONBOARD_CREDIT,
  ONBOARD_HBAR,
  ONBOARD_QVUSD,
  ONBOARD_SCHEMA,
  ONBOARD_TOPIC_ID,
  onboardMessage,
  revertReason,
  SPEND_SCHEMA,
  spendCalldata,
  spendMessage,
} from "./onboard-core.mjs";

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
const RPC = "https://testnet.hashio.io/api";
const OPERATOR_EVM = "0x620b69e63699edf397146d1306e38fc9f289f981";
const EVM_RE = /^0x[0-9a-f]{40}$/;
const DAY = 86_400_000;
export const ONBOARD_LIMITS = { perIpPerDay: 4, deskPerDay: 150, spendPerIpPerHour: 240, refundsPerWalletPerDay: 20 } as const;
const REFUND_SCHEMA = "q-vitrn/refund@1";
/** Owner rule: no service costs more than 2 QVUSD, even on testnet. The contract cap (5) stays as a ceiling. */
const MAX_PRICE = Math.min(2, GATE_MAX_PER_SPEND);
const REFUND_WINDOW_SEC = 30 * 60;
const ONBOARD_MEMO = "qvitrn/onboard@1";

/**
 * Where the starter funds come from (additive modes):
 *  - "faucet" (default): PQFaucet pays the HBAR, the wallet QVUSD and the credit backing from its own
 *    balance; the chain enforces one claim per address and a daily cap. The operator only sends the call.
 *  - "operator": the original path, one operator TransferTransaction. Only when QVITRN_ONBOARD_SOURCE=operator.
 */
export const ONBOARD_SOURCE: "faucet" | "operator" = process.env.QVITRN_ONBOARD_SOURCE === "operator" ? "operator" : "faucet";
/** Lazy account creation (about 587k gas) plus the token auto-association (about 719k gas) dominate the claim. */
const FAUCET_CLAIM_GAS = 1_700_000;

function explainFaucetRevert(reason: string): string {
  if (reason === "day") return `The faucet contract already paid its ${FAUCET_CLAIMS_PER_DAY} claims today (on-chain cap). Try tomorrow.`;
  if (reason === "desk") return "Only a desk address may call the faucet.";
  return explainGateRevert(reason);
}

async function faucetWord(selector: string): Promise<bigint | null> {
  const r = await ethCall("0x" + selector, FAUCET_EVM).catch(() => null);
  return r?.ok && r.result.length > 2 ? BigInt(r.result) : null;
}

export async function faucetClaimed(evm: string): Promise<boolean | null> {
  // A wallet that claimed from PQFaucet v1 (paused and empty since the v2 migration) does not claim again.
  const [v2, v1] = await Promise.all([FAUCET_EVM, FAUCET_V1_EVM].map((to) => ethCall(faucetClaimedCalldata(evm), to).catch(() => null)));
  const read = (r: { ok: boolean; result: string } | null) => (r?.ok && r.result.length > 2 ? BigInt(r.result) === 1n : null);
  const a = read(v2);
  const b = read(v1);
  if (a === true || b === true) return true;
  return a === null ? null : false;
}

/** keccak256 of a namespaced string: the once-only reference for fundGate and payOut. */
function faucetRef(kind: string, id: string): string {
  return keccakHex(utf8(`q-vitrn/faucet-ref@1\n${kind}\n${id}`));
}

export { backupDeskConfigured, deskReady };

/**
 * Call a contract as a desk. The operator sends it; if the operator key fails (bad key, no HBAR,
 * no key loaded) the backup desk that 2 of 3 guardians registered sends the same call. Safe to
 * repeat: PQFaucet2 pays a claim once per address and a fundGate / payOut once per ref;
 * PQSpendGate2 credits once per ref, binds once, migrates once and spends once per nonce.
 */
export async function deskExec(
  contractId: string,
  data: string,
  gas: number,
  memo: string,
  opts: { forceBackup?: boolean } = {},
): Promise<{ id: string; status: string; sequence: string; desk: "operator" | "backup"; operatorError?: string }> {
  return withDesk(
    (sdk, c) =>
      submitTx(sdk, c, () =>
        new sdk.ContractExecuteTransaction()
          .setContractId(contractId)
          .setGas(gas)
          .setFunctionParameters(Buffer.from(data.slice(2), "hex"))
          .setTransactionMemo(memo.slice(0, 99)),
      ),
    { forceBackup: opts.forceBackup, failed: (r) => r.status },
  );
}

export async function faucetExec(data: string, gas: number, memo: string, opts: { forceBackup?: boolean } = {}) {
  return deskExec(FAUCET_ID, data, gas, memo, opts);
}

/** Submit a topic message as a desk (operator, else the backup desk; both hold the 1-of-2 submit key). */
export async function deskTopicSubmit(topicId: string, message: string | Uint8Array, opts: { forceBackup?: boolean } = {}) {
  return withDesk(
    (sdk, c) => submitTx(sdk, c, () => new sdk.TopicMessageSubmitTransaction().setTopicId(topicId).setMessage(typeof message === "string" ? message : Buffer.from(message))),
    { forceBackup: opts.forceBackup, failed: (r) => r.status },
  );
}

/** A failover drill: the desk stress header plus x-qvitrn-failover-test: 1 skips the operator for faucet calls. */
/** Drill only (desk header required): a shorter seal write budget, to exercise the multi-request path with a small batch. */
export function sealBudgetDrill(request: Request | null): number | null {
  if (!request || !deskBypass(request)) return null;
  const ms = Number(request.headers.get("x-qvitrn-seal-budget") ?? "");
  return Number.isFinite(ms) && ms >= 0 && ms < 20_000 ? ms : null;
}

function forceBackup(request: Request | null): boolean {
  return Boolean(request && request.headers.get("x-qvitrn-failover-test") === "1" && deskBypass(request));
}

/** Public, read-only view of the faucet: balance, per-claim amounts, counters and runway. */
export async function faucetStatus() {
  const [acct, paused, totalClaims, claimsToday, currentDay, hbarPerClaim, deskRebate, toWallet, toGate, perDay] = await Promise.all([
    mirrorJson<{ balance?: { balance?: number; tokens?: { token_id: string; balance: number }[] } }>(`/accounts/${FAUCET_ID}?transactions=false`),
    faucetWord(SELECTORS.faucetPaused),
    faucetWord(SELECTORS.faucetTotalClaims),
    faucetWord(SELECTORS.faucetClaimsToday),
    faucetWord(SELECTORS.faucetCurrentDay),
    faucetWord(SELECTORS.faucetHbarPerClaim),
    faucetWord(SELECTORS.faucetDeskRebate),
    faucetWord(SELECTORS.faucetQvusdToWallet),
    faucetWord(SELECTORS.faucetQvusdToGate),
    faucetWord(SELECTORS.faucetClaimsPerDay),
  ]);
  const tinybars = Number(acct?.balance?.balance ?? 0);
  let qvusd = Number(acct?.balance?.tokens?.find((t) => t.token_id === TOKEN_ID)?.balance ?? NaN);
  if (!Number.isFinite(qvusd)) {
    const t = await mirrorJson<{ tokens?: { balance: number }[] }>(`/accounts/${FAUCET_ID}/tokens?token.id=${TOKEN_ID}&limit=1`);
    qvusd = Number(t?.tokens?.[0]?.balance ?? 0);
  }
  const perClaimTinybars = Number((hbarPerClaim ?? 0n) + (deskRebate ?? 0n));
  const perClaimQvusd = Number((toWallet ?? 0n) + (toGate ?? 0n));
  const today = Math.floor(Date.now() / 86_400_000);
  const runway = Math.min(perClaimTinybars ? Math.floor(tinybars / perClaimTinybars) : Infinity, perClaimQvusd ? Math.floor(qvusd / perClaimQvusd) : Infinity);
  return {
    contractId: FAUCET_ID,
    contractEvm: FAUCET_EVM,
    source: ONBOARD_SOURCE,
    hbar: tinybars / 1e8,
    qvusd,
    paused: paused === null ? null : paused === 1n,
    totalClaims: totalClaims === null ? null : Number(totalClaims),
    claimsToday: claimsToday === null ? null : Number(currentDay) === today ? Number(claimsToday) : 0,
    claimsPerDay: perDay === null ? null : Number(perDay),
    perClaim: { hbar: Number(hbarPerClaim ?? 0n) / 1e8, deskRebateHbar: Number(deskRebate ?? 0n) / 1e8, qvusdToWallet: Number(toWallet ?? 0n), qvusdToGate: Number(toGate ?? 0n) },
    runwayClaims: Number.isFinite(runway) ? runway : null,
    flows: await faucetFlows(),
    desks: { operator: OPERATOR_ID, backup: BACKUP_DESK_ID || null, backupLoaded: backupDeskConfigured(), health: deskHealth() },
    gate: await gateStatus(),
  };
}

async function faucetFlows() {
  const [gateToday, payoutToday, totalToGate, totalPaidOut] = await Promise.all([
    faucetWord(SELECTORS.faucetGateToday),
    faucetWord(SELECTORS.faucetPayoutToday),
    faucetWord(SELECTORS.faucetTotalToGate),
    faucetWord(SELECTORS.faucetTotalPaidOut),
  ]);
  const n = (x: bigint | null) => (x === null ? null : Number(x));
  return { gateToday: n(gateToday), payoutToday: n(payoutToday), totalToGate: n(totalToGate), totalPaidOut: n(totalPaidOut) };
}

type Ok<T> = { ok: true } & T;
type Fail = { ok: false; status: number; detail: string; step?: string; expectedNonce?: number; spendTx?: string };

function operatorKeyHex(): string {
  return deskSecret();
}

/** PQSpendGate2 headline numbers (public). */
async function gateStatus() {
  const word = async (sel: string) => {
    const r = await ethCall("0x" + sel).catch(() => null);
    return r?.ok && r.result.length > 2 ? Number(BigInt(r.result)) : null;
  };
  // The deprecated v1 gate is retired (docs/qvitrn/gate-v2/V1-RETIRED.md): it owes no credit and holds no QVUSD,
  // so its credit() always reverts "backing" and nothing there can be spent or withdrawn twice. Shown for audit.
  const legacyWord = async () => {
    if (!GATE_V1_EVM) return null;
    const r = await ethCall("0x" + SELECTORS.totalCredit, GATE_V1_EVM).catch(() => null);
    return r?.ok && r.result.length > 2 ? Number(BigInt(r.result)) : null;
  };
  const [spare, totalCredit, open, legacyTotalCredit] = await Promise.all([word(SELECTORS.spare), word(SELECTORS.totalCredit), word(SELECTORS.migrationOpen), legacyWord()]);
  return { contractId: GATE_ID, contractEvm: GATE_EVM, spare, totalCredit, migrationOpen: open === null ? null : open === 1, legacy: GATE_V1_EVM, legacyTotalCredit, legacyRetired: legacyTotalCredit === 0 };
}

/** Lets a desk-run stress test skip the per-IP window (never the global caps). */
function deskBypass(request: Request): boolean {
  const header = request.headers.get("x-qvitrn-desk") ?? "";
  const key = operatorKeyHex();
  if (!key || !/^[0-9a-f]{64}$/.test(header)) return false;
  const day = new Date().toISOString().slice(0, 10);
  const derived = createHash("sha384").update("q-vitrn/desk-stress@1\n").update(key).digest();
  const want = createHmac("sha256", derived).update(day).digest();
  const got = Buffer.from(header, "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

type SdkClient = import("@hiero-ledger/sdk").Client;
const g = globalThis as typeof globalThis & {
  __qvSdkClient__?: SdkClient;
  __qvOnboardLocks__?: Map<string, number>;
};
const locks: Map<string, number> = (g.__qvOnboardLocks__ ??= new Map());
const gx = globalThis as typeof globalThis & { __qvGateMem__?: Map<string, { nonce: number; credit: number; at: number }> };
const gateMemory: Map<string, { nonce: number; credit: number; at: number }> = (gx.__qvGateMem__ ??= new Map());

async function rememberGate(evm: string, nonce: number, credit: number) {
  gateMemory.set(evm, { nonce, credit, at: Date.now() });
  if (gateMemory.size > 5000) for (const [k, v] of gateMemory) if (Date.now() - v.at > 600_000) gateMemory.delete(k);
  await sharedSet(`gate-state:${evm}`, { nonce, credit, at: Date.now() }, 600);
}

/** Read the gate from a consensus node (ContractCallQuery), not the lagging mirror. */
async function freshGate(evm: string, opts: { pkFromRelay?: boolean } = {}): Promise<{ nonce: number; credit: number; pkKeccak: string } | null> {
  const before = deskHealth().operator;
  const r = await freshGateOnce(evm, opts);
  if (r || deskHealth().operator === before) return r;
  return freshGateOnce(evm, opts); // the operator was just marked down: ask again as the backup desk
}

async function freshGateOnce(evm: string, opts: { pkFromRelay?: boolean } = {}): Promise<{ nonce: number; credit: number; pkKeccak: string } | null> {
  try {
    const { sdk, c } = await primaryDesk();
    // Each consensus query costs about 0.05 HBAR. The bound key hash never changes after the bind,
    // so callers that only need it to compare may read it through the relay and skip one query.
    const relayPk = async (): Promise<string> => {
      const r = await ethCall(gateReadCalldata("pqKeyOf", evm)).catch(() => ({ ok: false, result: "", revert: "" }));
      const hex = r.ok ? r.result.replace(/^0x/, "").padStart(64, "0").slice(0, 64) : "";
      return /[1-9a-f]/.test(hex) ? hex : "";
    };
    const call = async (name: "nonceOf" | "creditOf" | "pqKeyOf") => {
      const data = gateReadCalldata(name, evm);
      const r = await new sdk.ContractCallQuery()
        .setContractId(GATE_ID)
        .setGas(25_000)
        .setFunctionParameters(Buffer.from(data.slice(2), "hex"))
        .setMaxQueryPayment(new sdk.Hbar(1))
        .execute(c);
      return Buffer.from(r.asBytes()).toString("hex").padStart(64, "0").slice(0, 64);
    };
    const [n, cr, relayed] = await Promise.all([call("nonceOf"), call("creditOf"), opts.pkFromRelay ? relayPk() : Promise.resolve("")]);
    const pk = relayed || (await call("pqKeyOf"));
    const out = { nonce: Number(BigInt("0x" + n)), credit: Number(BigInt("0x" + cr)), pkKeccak: /[1-9a-f]/.test(pk) ? pk : "" };
    await rememberGate(evm, out.nonce, out.credit);
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (KEY_FAILED.test(msg)) markOperatorDown(msg);
    return null;
  }
}

/**
 * The desk's daily setup cap (150) uses the same counter and day as PQFaucet2's on-chain cap
 * (claimsPerDay = 150 per UTC day), so the server and the contract agree on every setup. In operator
 * mode (no faucet) it counts the onboarding receipts of the last 24 h on both side topics instead.
 */
async function setupsToday(): Promise<number | null> {
  if (ONBOARD_SOURCE === "faucet") {
    const [count, day] = await Promise.all([faucetWord(SELECTORS.faucetClaimsToday), faucetWord(SELECTORS.faucetCurrentDay)]);
    if (count === null || day === null) return null;
    return Number(day) === Math.floor(Date.now() / DAY) ? Number(count) : 0;
  }
  const counts = await Promise.all([ONBOARD_TOPIC_ID, ...LEGACY_ONBOARD_TOPICS].map((t) => countRecentTopicSchema(t, ONBOARD_SCHEMA)));
  return counts.some((n) => n === null) ? null : counts.reduce<number>((acc, n) => acc + (n ?? 0), 0);
}

/** Short, salted tag of the caller IP. Stored in the onboarding receipt so the per-IP cap is durable. */
function ipTag(request: Request): string {
  const key = operatorKeyHex();
  const salt = createHash("sha384").update("q-vitrn/ip-tag@1\n").update(key || "none").digest();
  return createHmac("sha256", salt).update(clientIp(request)).digest("hex").slice(0, 16);
}

/** Onboards from this IP tag in the last 24 h, read from the durable side topic. */
async function onboardsFromIp(tag: string): Promise<number | null> {
  // The current side topic and the earlier one (receipts from the last 24 h may sit on either).
  let total = 0;
  for (const topic of [ONBOARD_TOPIC_ID, ...LEGACY_ONBOARD_TOPICS]) {
    const n = await onboardsFromIpOn(topic, tag);
    if (n === null) return null;
    total += n;
  }
  return total;
}

async function onboardsFromIpOn(topic: string, tag: string): Promise<number | null> {
  const since = (Date.now() / 1000 - 86400).toFixed(0);
  let url: string | null = `${MIRROR}/topics/${topic}/messages?timestamp=gte:${since}&limit=100&order=desc`;
  let count = 0;
  let pages = 0;
  try {
    while (url && pages < 5) {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) return null;
      const body = (await res.json()) as { messages?: { message: string }[]; links?: { next?: string | null } };
      for (const m of body.messages ?? []) {
        const text = Buffer.from(m.message, "base64").toString("utf8");
        if (text.startsWith(`{"v":"${ONBOARD_SCHEMA}"`) && text.includes(`"ip":"${tag}"`)) count += 1;
      }
      url = body.links?.next ? `https://testnet.mirrornode.hedera.com${body.links.next}` : null;
      pages += 1;
    }
    return count;
  } catch {
    return null;
  }
}

/**
 * PQSpendGate2 backs credit from its own spare pool (seeded by 2 of 3 guardians from PQFaucet2;
 * spend income returns to it). The desk cannot pull more from the faucet into v2, so a low pool is
 * only reported (faucet status) for the guardians to refill.
 */
const GATE_POOL_TARGET = 100_000;
async function topUpGate(): Promise<string> {
  return "";
}

/**
 * Income routing. PQSpendGate2 keeps spend income as spare backing; spare above the pool target goes
 * to the fixed treasury, PQFaucet2 (toTreasury, desk-callable, no other destination). Any QVUSD
 * still on the operator account (v1 gate income) is moved into PQFaucet2 as well: the operator keeps
 * no float, demos are paid by PQFaucet2 payOut.
 */
const OPERATOR_QVUSD_FLOAT = 0;
export async function sweepIncome(): Promise<string> {
  if (!lock("sweep-income", 10 * 60_000)) return "";
  const txs: string[] = [];
  try {
    const sp = await ethCall("0x" + SELECTORS.spare).catch(() => null);
    const spare = sp?.ok && sp.result.length > 2 ? Number(BigInt(sp.result)) : 0;
    if (spare - GATE_POOL_TARGET >= 100) {
      const data = "0x" + SELECTORS.toTreasury + (spare - GATE_POOL_TARGET).toString(16).padStart(64, "0");
      const r = await deskExec(GATE_ID, data, 250_000, "qvitrn/gate-income@2 -> PQFaucet2");
      if (r.status === "SUCCESS") txs.push(r.id);
    }
  } catch {
    // Best effort; retried on a later spend.
  }
  try {
    const tokens = await mirrorJson<{ tokens?: { balance: number }[] }>(`/accounts/${OPERATOR_ID}/tokens?token.id=${TOKEN_ID}&limit=1`);
    const held = Number(tokens?.tokens?.[0]?.balance ?? 0);
    const move = held - OPERATOR_QVUSD_FLOAT;
    if (move >= 1) {
      const { sdk, c } = await deskClient("operator");
      const tx = await submitTx(sdk, c, () =>
        new sdk.TransferTransaction()
          .addTokenTransfer(TOKEN_ID, OPERATOR_ID, -move)
          .addTokenTransfer(TOKEN_ID, FAUCET_ID, move)
          .setTransactionMemo("qvitrn/sweep-income@1 -> PQFaucet2"),
      );
      if (tx.status === "SUCCESS") txs.push(tx.id);
    }
  } catch {
    // The operator may be down; only it can move its own balance. Nothing else depends on it.
  }
  if (!txs.length) unlock("sweep-income");
  return txs.join(",");
}

/** Operator-only client (legacy operator onboarding mode and cage demos co-signed by the operator). */
async function client() {
  const { sdk, c } = await deskClient("operator");
  return { sdk, c };
}

function lock(id: string, ms = 60_000): boolean {
  const now = Date.now();
  const held = locks.get(id);
  if (held && held > now) return false;
  locks.set(id, now + ms);
  if (locks.size > 5000) for (const [k, v] of locks) if (v < now) locks.delete(k);
  return true;
}
function unlock(id: string) {
  locks.delete(id);
}

/** Wait (briefly) for a lock instead of refusing at once: parallel payments from one wallet queue up. */
async function waitLock(id: string, ms: number, waitMs: number): Promise<boolean> {
  const until = Date.now() + waitMs;
  while (!lock(id, ms)) {
    if (Date.now() > until) return false;
    await new Promise((r) => setTimeout(r, 200 + Math.floor(Math.random() * 200)));
  }
  return true;
}

// Operator transactions share one payer. Many in flight at once make nodes answer BUSY until the
// SDK gives up ("retry failed after maximum attempts"), so cap concurrency per instance.
const OP_SLOTS = 4;
const opQueue: { busy: number; waiting: (() => void)[] } = { busy: 0, waiting: [] };
async function withOpSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (opQueue.busy >= OP_SLOTS) await new Promise<void>((r) => opQueue.waiting.push(r));
  opQueue.busy += 1;
  try {
    return await fn();
  } finally {
    opQueue.busy -= 1;
    opQueue.waiting.shift()?.();
  }
}

type Sdk = typeof import("@hiero-ledger/sdk");
type AnyTx = { setTransactionId(id: unknown): unknown; execute(c: unknown): Promise<{ getReceipt(c: unknown): Promise<{ status: { toString(): string }; topicSequenceNumber?: { toString(): string } | null }> }> };

/**
 * Submit an operator transaction with a fixed transaction id and retry transient failures.
 * Re-sending the same id is safe: if the first copy reached consensus, the network answers
 * DUPLICATE_TRANSACTION and we read that copy's receipt, so nothing executes twice.
 */
async function submitTx(
  sdk: Sdk,
  c: InstanceType<Sdk["Client"]>,
  build: () => AnyTx,
  txId?: InstanceType<Sdk["TransactionId"]>,
): Promise<{ id: string; status: string; sequence: string }> {
  const payer = c.operatorAccountId ?? sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID);
  const newId = () => sdk.TransactionId.generate(payer);
  let id = txId ?? newId();
  let lastErr: unknown = null;
  // Statuses that mean "not executed, try again": safe to resend under a new transaction id.
  const THROTTLED = /THROTTLED_AT_CONSENSUS|BUSY|PLATFORM_TRANSACTION_NOT_CREATED|PLATFORM_NOT_ACTIVE/;
  const ATTEMPTS = 6;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    try {
      const tx = build();
      tx.setTransactionId(id);
      const resp = await withOpSlot(() => tx.execute(c));
      const r = await resp.getReceipt(c);
      return { id: id.toString(), status: r.status.toString(), sequence: r.topicSequenceNumber?.toString() ?? "" };
    } catch (err) {
      lastErr = err;
      let msg = err instanceof Error ? err.message : String(err);
      if (/DUPLICATE_TRANSACTION/.test(msg)) {
        try {
          const r = await new sdk.TransactionReceiptQuery().setTransactionId(id).execute(c);
          return { id: id.toString(), status: r.status.toString(), sequence: r.topicSequenceNumber?.toString() ?? "" };
        } catch (e2) {
          lastErr = e2;
          msg = e2 instanceof Error ? e2.message : String(e2);
        }
      }
      const receiptFail = (lastErr as { name?: string })?.name === "ReceiptStatusError" || /receipt for transaction .* contained error status/i.test(msg);
      if (receiptFail && THROTTLED.test(msg)) {
        // Testnet throttled it at consensus: it did not execute. Resend under a new id, with backoff.
        if (attempt === ATTEMPTS - 1) break;
        id = newId();
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1) + Math.floor(Math.random() * 1500)));
        continue;
      }
      // Any other failure status (revert, insufficient balance) is final: do not resend.
      if (receiptFail) {
        const m = /status ([A-Z_]+)/.exec(msg);
        return { id: id.toString(), status: m?.[1] ?? "FAILED", sequence: "" };
      }
      const transient = /retry failed|max(imum)? attempts|BUSY|PLATFORM_|UNAVAILABLE|DEADLINE|timeout|timed out|ECONNRESET|503|RST_STREAM|INVALID_NODE_ACCOUNT|TRANSACTION_EXPIRED|INVALID_TRANSACTION_START/i.test(msg);
      if (!transient || attempt === ATTEMPTS - 1) break;
      // An expired id was never processed; start over with a new one.
      if (/TRANSACTION_EXPIRED|INVALID_TRANSACTION_START/.test(msg)) id = newId();
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1) + Math.floor(Math.random() * 1000)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

async function ethCall(data: string, to: string = GATE_EVM, from = OPERATOR_EVM): Promise<{ ok: boolean; result: string; revert: string }> {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ from, to, data, gas: "0x493e0" }, "latest"] }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json()) as { result?: string; error?: { message?: string; data?: string } };
  if (typeof body.result === "string") return { ok: true, result: body.result, revert: "" };
  return { ok: false, result: "", revert: revertReason(body.error?.data ?? "") || (body.error?.message ?? "eth_call failed") };
}

async function mirrorJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${MIRROR}${path}`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export type WalletStatus = {
  evm: string;
  accountId: string;
  exists: boolean;
  hbar: number;
  qvusd: number;
  keyType: string;
  bound: boolean;
  pkKeccak: string;
  gateNonce: number;
  credit: number;
  onboarded: boolean;
};

export async function walletStatus(evm: string): Promise<WalletStatus> {
  const e = evm.toLowerCase();
  const [acct, pk, nonce, creditRead] = await Promise.all([
    mirrorJson<{ account?: string; balance?: { balance?: number; tokens?: { token_id: string; balance: number }[] }; key?: { _type?: string } | null }>(
      `/accounts/${e}?transactions=false`,
    ),
    ethCall(gateReadCalldata("pqKeyOf", e)).catch(() => ({ ok: false, result: "", revert: "" })),
    ethCall(gateReadCalldata("nonceOf", e)).catch(() => ({ ok: false, result: "", revert: "" })),
    ethCall(gateReadCalldata("creditOf", e)).catch(() => ({ ok: false, result: "", revert: "" })),
  ]);
  const accountId = acct?.account ?? "";
  let qvusd = Number(acct?.balance?.tokens?.find((t) => t.token_id === TOKEN_ID)?.balance ?? 0);
  if (accountId && !acct?.balance?.tokens?.length) {
    const tokens = await mirrorJson<{ tokens?: { balance: number }[] }>(`/accounts/${accountId}/tokens?token.id=${TOKEN_ID}&limit=1`);
    qvusd = Number(tokens?.tokens?.[0]?.balance ?? 0);
  }
  let pkKeccak = pk.ok ? pk.result.replace(/^0x/, "").padStart(64, "0") : "";
  let bound = Boolean(pkKeccak && /[1-9a-f]/.test(pkKeccak));
  let gateNonce = nonce.ok && nonce.result.length > 2 ? Number(BigInt(nonce.result)) : 0;
  let credit = creditRead.ok && creditRead.result.length > 2 ? Number(BigInt(creditRead.result)) : 0;
  // The relay's eth_call can fail under load or lag a fresh bind. For an existing account, ask a
  // consensus node instead so a set-up wallet never shows as "not set up" after a reload.
  const knownEarly = gateMemory.get(e);
  if (accountId && (!pk.ok || !nonce.ok || !creditRead.ok || (!bound && knownEarly))) {
    const fresh = await freshGate(e);
    if (fresh) {
      pkKeccak = fresh.pkKeccak;
      bound = Boolean(fresh.pkKeccak);
      gateNonce = Math.max(gateNonce, fresh.nonce);
      credit = fresh.nonce >= gateNonce ? fresh.credit : credit;
    }
  }
  // Deprecated v1 gate: a wallet bound there is moved into v2 once, on first sight.
  if (accountId && !bound) {
    const moved = await ensureMigrated(e);
    if (moved) {
      pkKeccak = moved.pkKeccak;
      bound = true;
      gateNonce = moved.nonce;
      credit = moved.credit;
    }
  }
  // Nonce manager overlay: the relay's eth_call reads mirror state that lags consensus by a few
  // seconds. The desk remembers the last state it wrote (or read from a consensus node), and the
  // newer of the two wins, so a page never sees credit 50 / nonce 0 right after a spend.
  const known = (await sharedGet(`gate-state:${e}`).catch(() => undefined)) as { nonce?: number; credit?: number; at?: number } | undefined;
  const mem = gateMemory.get(e);
  for (const k of [known, mem]) {
    if (!k || typeof k.nonce !== "number") continue;
    const recent = typeof k.at === "number" && Date.now() - k.at < 30_000;
    if (k.nonce > gateNonce || (k.nonce === gateNonce && recent)) {
      gateNonce = k.nonce;
      if (typeof k.credit === "number") credit = k.credit;
    }
  }
  return {
    evm: e,
    accountId,
    exists: Boolean(accountId),
    hbar: Number(acct?.balance?.balance ?? 0) / 1e8,
    qvusd,
    keyType: acct?.key?._type ?? (accountId ? "ECDSA_SECP256K1 (alias, not yet used)" : ""),
    bound,
    pkKeccak: bound ? pkKeccak : "",
    gateNonce,
    credit,
    onboarded: bound,
  };
}

export function newOnboardNonce(evm: string): string | null {
  return issueNonce("onboard", evm.toLowerCase(), 15 * 60 * 1000);
}

async function anchorSide(message: string): Promise<{ sequence: string; tx: string; desk?: string } | null> {
  try {
    const tx = await deskTopicSubmit(ONBOARD_TOPIC_ID, message);
    if (tx.status !== "SUCCESS") return null;
    return { sequence: tx.sequence, tx: tx.id, desk: tx.desk };
  } catch {
    return null;
  }
}

/** Once-only credit reference in PQSpendGate2 (starter credit per wallet, one refund per payment). */
function gateRef(kind: string, id: string): string {
  return keccakHex(utf8(`q-vitrn/gate2-ref@1\n${kind}\n${id}`));
}

/**
 * Move a wallet bound in PQSpendGate v1 (deprecated) into v2, once: the same key hash, credit and
 * payment number, read from v1 on the relay. The v2 contract refuses a second import per wallet.
 */
async function ensureMigrated(evm: string): Promise<{ pkKeccak: string; nonce: number; credit: number; tx: string } | null> {
  if (!GATE_V1_EVM) return null;
  if (!lock(`migrate:${evm}`, 60_000)) return null;
  try {
    const read = async (name: "pqKeyOf" | "nonceOf" | "creditOf") => {
      const r = await ethCall(gateReadCalldata(name, evm), GATE_V1_EVM).catch(() => null);
      return r?.ok && r.result.length > 2 ? r.result.replace(/^0x/, "").padStart(64, "0").slice(0, 64) : null;
    };
    const pk = await read("pqKeyOf");
    if (!pk || !/[1-9a-f]/.test(pk)) return null;
    const [n, cr] = await Promise.all([read("nonceOf"), read("creditOf")]);
    if (n === null || cr === null) return null;
    const row = { user: evm, pkKeccak: pk, credit: Number(BigInt("0x" + cr)), nonce: Number(BigInt("0x" + n)) };
    const data = gate2MigrateCalldata([row]);
    const sim = await ethCall(data).catch(() => null);
    if (sim && !sim.ok) return null; // "migrated" (already in v2), "closed", or a bound v2 key
    const tx = await deskExec(GATE_ID, data, 250_000, "qvitrn/gate-migrate@2");
    if (tx.status !== "SUCCESS") return null;
    await rememberGate(evm, row.nonce, row.credit);
    return { pkKeccak: pk, nonce: row.nonce, credit: row.credit, tx: tx.id };
  } catch {
    return null;
  } finally {
    unlock(`migrate:${evm}`);
  }
}

async function alreadyFunded(accountId: string): Promise<boolean> {
  if (!accountId) return false;
  const body = await mirrorJson<{ transactions?: { memo_base64?: string; result?: string; name?: string }[] }>(
    `/transactions?account.id=${accountId}&transactiontype=CRYPTOTRANSFER&limit=25&order=asc`,
  );
  const memo = Buffer.from(ONBOARD_MEMO).toString("base64");
  return Boolean(body?.transactions?.some((t) => t.memo_base64 === memo && t.result === "SUCCESS"));
}

export async function onboard(
  request: Request,
  input: { evm?: unknown; nonce?: unknown; ecdsaSignature?: unknown; publicKeyHex?: unknown; signatureHex?: unknown },
): Promise<Ok<Record<string, unknown>> | Fail> {
  const evm = String(input.evm ?? "").toLowerCase();
  const nonce = String(input.nonce ?? "");
  if (!EVM_RE.test(evm)) return { ok: false, status: 400, detail: "Connect a wallet first. The address must look like 0x followed by 40 hex characters." };
  const pk = fromHex(String(input.publicKeyHex ?? ""));
  const sig = fromHex(String(input.signatureHex ?? ""));
  if (pk.length !== ML_DSA_65.publicKeyBytes || sig.length !== ML_DSA_65.signatureBytes) {
    return { ok: false, status: 400, detail: "The page did not send a full ML-DSA-65 key and signature. Reload and try again." };
  }
  const pkKeccak = keccakHex(pk);
  const message = onboardMessage({ evm, nonce, pkKeccak });
  const recovered = recoverPersonalSign(message, String(input.ecdsaSignature ?? ""));
  if (!recovered || recovered.toLowerCase() !== evm) {
    return { ok: false, status: 401, detail: "The wallet signature does not match this address. Approve the signature request in your wallet.", step: "sign" };
  }
  if (!verifyMlDsa65(sig, utf8(message), pk)) {
    return { ok: false, status: 401, detail: "The lattice signature did not verify. Reload the page and try again.", step: "sign" };
  }

  const status = await walletStatus(evm);
  if (status.bound && status.pkKeccak !== pkKeccak) {
    return {
      ok: false,
      status: 409,
      detail: "This wallet is already set up with a different lattice key (another browser?). Use that browser, or bind this key yourself from the wallet.",
      step: "bind",
    };
  }
  // Funding and the gate call run in that order, so a bound key means the wallet was funded.
  if (status.bound) {
    return { ok: true, already: true, status, detail: "This wallet is already set up. Nothing was sent twice." };
  }

  const nonceOk = await checkNonce("onboard", evm, nonce);
  if (!nonceOk.ok) return { ok: false, status: 400, detail: `${nonceOk.detail} The page fetches a new one when you retry.`, step: "nonce" };

  const tag = ipTag(request);
  const bypass = deskBypass(request);
  if (!bypass) {
    // Durable layer: count this IP's onboarding receipts on the side topic (shared by every
    // function instance). Fast layer: memory + Runtime Cache, which also covers the few seconds
    // before the mirror shows a receipt.
    const fromIp = await onboardsFromIp(tag);
    if (fromIp === null) return { ok: false, status: 503, detail: "The mirror did not answer, so the per-IP limit could not be checked. Try again in a minute." };
    if (fromIp >= ONBOARD_LIMITS.perIpPerDay) {
      return { ok: false, status: 429, detail: `This network already set up ${fromIp} wallets in the last 24 hours (limit ${ONBOARD_LIMITS.perIpPerDay} per IP). This limit stops one machine from draining the faucet. Wallets already set up keep working.` };
    }
    // Same budget as the durable count (not "limit minus durable count", which counted every
    // set-up twice and cut the cap to about half). This layer only covers set-ups in flight.
    const ip = await rateLimit("onboard-ip", tag, ONBOARD_LIMITS.perIpPerDay, DAY);
    if (!ip.ok) return { ok: false, status: 429, detail: `${ip.detail} This limit stops one machine from draining the faucet.` };
    if (!lock(`onboard-ip:${tag}`, 30_000)) return { ok: false, status: 429, detail: "Another wallet from this network is being set up right now. Wait 30 seconds and retry." };
  }
  const recent = await setupsToday();
  if (recent === null) return { ok: false, status: 503, detail: "The mirror did not answer, so the daily cap could not be checked. Try again in a minute." };
  if (recent >= ONBOARD_LIMITS.deskPerDay) {
    return { ok: false, status: 429, detail: `The faucet already set up ${recent} wallets today (cap ${ONBOARD_LIMITS.deskPerDay} per UTC day, the same cap PQFaucet2 enforces on chain). Try after 00:00 UTC (05:30 IST).` };
  }
  if (!lock(`onboard:${evm}`, 90_000)) return { ok: false, status: 409, detail: "Setup for this wallet is already running. Wait a few seconds, then refresh." };
  // Shared across instances (Runtime Cache): one funding attempt per address per 10 minutes.
  const once = await rateLimit("onboard-evm", evm, 1, 10 * 60 * 1000);
  if (!once.ok) {
    unlock(`onboard:${evm}`);
    return { ok: false, status: 409, detail: "Setup for this wallet already ran a moment ago. Refresh the page to see the result." };
  }

  try {
    let fundTx = "";
    let fundSource: "faucet" | "operator" = ONBOARD_SOURCE;
    let fundDesk: "operator" | "backup" | "" = "";
    let fundDeskNote = "";
    const claimedOnChain = await faucetClaimed(evm);
    if (claimedOnChain === true) {
      fundSource = "faucet";
    } else if (await alreadyFunded(status.accountId)) {
      fundSource = "operator";
    } else if (ONBOARD_SOURCE === "faucet") {
      if (claimedOnChain === null) {
        await rateLimitRelease("onboard-evm", evm, 10 * 60 * 1000);
        return { ok: false, status: 503, detail: "The relay did not answer, so the faucet's one-claim check could not run. Press retry.", step: "net" };
      }
      // PQFaucet pays from its own balance. The chain enforces one claim per address and the daily cap;
      // a second claim reverts with "claimed". (A dry run cannot model the lazy account creation, so the
      // desk checks the cheap conditions first and lets the chain decide the rest.)
      const paused = await faucetWord(SELECTORS.faucetPaused);
      if (paused === 1n) {
        await rateLimitRelease("onboard-evm", evm, 10 * 60 * 1000);
        return { ok: false, status: 503, detail: explainFaucetRevert("paused"), step: "fund" };
      }
      const data = faucetClaimCalldata(evm, pkKeccak);
      const claimed = await faucetExec(data, FAUCET_CLAIM_GAS, "qvitrn/faucet-claim@1", { forceBackup: forceBackup(request) });
      fundDesk = claimed.desk;
      fundDeskNote = claimed.operatorError ?? "";
      if (claimed.status !== "SUCCESS") {
        await rateLimitRelease("onboard-evm", evm, 10 * 60 * 1000);
        const again = await faucetClaimed(evm);
        if (again !== true) {
          const sim = await ethCall(data, FAUCET_EVM).catch(() => null);
          const why = sim && !sim.ok && sim.revert && !/^hts-user$/.test(sim.revert) ? explainFaucetRevert(sim.revert) : `The faucet claim returned ${claimed.status}.`;
          return { ok: false, status: 502, detail: `${why} Nothing was sent; press retry.`, step: "fund" };
        }
      }
      fundTx = claimed.id;
      fundSource = "faucet";
    } else {
      const { sdk, c } = await client();
      const to = sdk.AccountId.fromEvmAddress(0, 0, evm);
      // Operator mode (QVITRN_ONBOARD_SOURCE=operator): one atomic transfer: HBAR for fees and a little
      // QVUSD to the wallet (Hedera creates the account from the alias and auto-associates the token),
      // plus the starter credit into the gate.
      const funded = await submitTx(sdk, c, () =>
        new sdk.TransferTransaction()
          .addHbarTransfer(OPERATOR_ID, new sdk.Hbar(-ONBOARD_HBAR))
          .addHbarTransfer(to, new sdk.Hbar(ONBOARD_HBAR))
          .addTokenTransfer(TOKEN_ID, OPERATOR_ID, -(ONBOARD_QVUSD + ONBOARD_CREDIT))
          .addTokenTransfer(TOKEN_ID, to, ONBOARD_QVUSD)
          .addTokenTransfer(TOKEN_ID, GATE_ID, ONBOARD_CREDIT)
          .setTransactionMemo(ONBOARD_MEMO),
      );
      if (funded.status !== "SUCCESS") {
        await rateLimitRelease("onboard-evm", evm, 10 * 60 * 1000);
        return { ok: false, status: 502, detail: `Funding returned ${funded.status}. Nothing was sent; press retry.`, step: "fund" };
      }
      fundTx = funded.id;
    }
    let bindTx = "";
    let bindDesk = "";
    if (!status.bound) {
      // PQSpendGate2: bind the key hash and credit the starter amount from the gate's spare pool,
      // once per wallet (the ref is checked on chain). Sent by the operator, else the backup desk.
      const data = gate2OnboardCalldata(evm, pkKeccak, ONBOARD_CREDIT, gateRef("onboard", evm));
      const sim = await ethCall(data);
      if (!sim.ok && (sim.revert === "bound" || sim.revert === "ref")) {
        return { ok: true, already: true, status, detail: "This wallet is already set up. Nothing was sent twice." };
      }
      if (!sim.ok) return { ok: false, status: 409, detail: explainGateRevert(sim.revert), step: "bind" };
      const bound = await deskExec(GATE_ID, data, 250_000, "qvitrn/gate-onboard@2", { forceBackup: forceBackup(request) });
      bindDesk = bound.desk;
      if (bound.status !== "SUCCESS") {
        await rateLimitRelease("onboard-evm", evm, 10 * 60 * 1000);
        return { ok: false, status: 502, detail: `Key bind returned ${bound.status}. The wallet is funded; press retry to bind the key.`, step: "bind" };
      }
      bindTx = bound.id;
    }
    const note = JSON.stringify({
      v: ONBOARD_SCHEMA,
      evm,
      ip: bypass ? "desk" : tag,
      pkKeccak,
      sigSha384: createHash("sha384").update(sig).digest("hex"),
      hbar: ONBOARD_HBAR,
      qvusd: ONBOARD_QVUSD,
      credit: ONBOARD_CREDIT,
      gate: GATE_ID,
      source: fundSource,
      faucet: fundSource === "faucet" ? FAUCET_ID : undefined,
      fundTx,
      fundDesk: fundDesk || undefined,
      bindTx,
      bindDesk: bindDesk || undefined,
    });
    // The wallet's lattice key is also its seal key: announce it on the material topic now, in
    // parallel with the receipt, so the first seal reuses a clean, earlier announcement.
    const [anchored, sealKey] = await Promise.all([
      anchorSide(note),
      import("./seal-key.server").then((m) => m.announceSealKey(pk)).catch(() => null),
    ]);
    void topUpGate();
    await rememberGate(evm, 0, ONBOARD_CREDIT);
    // The mirror needs a few seconds to show a brand-new account; poll so the page gets the id.
    let after = await walletStatus(evm);
    for (let i = 0; i < 6 && !after.accountId; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      after = await walletStatus(evm);
    }
    return {
      ok: true,
      already: false,
      fundTx,
      fundSource,
      faucet: FAUCET_ID,
      fundDesk,
      fundDeskNote: fundDeskNote || undefined,
      bindTx,
      bindDesk,
      gate: GATE_ID,
      sideDesk: anchored?.desk,
      sealKey: sealKey ? { kfirst: sealKey.kfirst, klast: sealKey.klast, announcedNow: sealKey.announcedNow } : null,
      sequence: anchored?.sequence ?? "",
      topicTx: anchored?.tx ?? "",
      topic: ONBOARD_TOPIC_ID,
      status: after,
      detail: `Account ${after.accountId || "(the mirror is catching up)"} is ready: ${ONBOARD_HBAR} HBAR for fees, ${ONBOARD_QVUSD} QVUSD in the wallet and ${ONBOARD_CREDIT} QVUSD of service credit${fundSource === "faucet" ? `, paid by the PQFaucet contract ${FAUCET_ID}` : ""}. Your lattice key is bound in the gate.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 200) : "unknown error";
    // Let the retry through: funding is skipped if it already landed and the bind is checked first.
    await rateLimitRelease("onboard-evm", evm, 10 * 60 * 1000);
    return { ok: false, status: 503, detail: `The network was busy and did not finish setup (${msg}). Press retry; nothing is sent twice.`, step: "net" };
  } finally {
    unlock(`onboard:${evm}`);
    unlock(`onboard-ip:${tag}`);
  }
}

export async function spend(
  request: Request,
  input: { evm?: unknown; service?: unknown; amount?: unknown; nonce?: unknown; request?: unknown; publicKeyHex?: unknown; signatureHex?: unknown },
  opts: { deferSide?: (receipt: Promise<{ sequence: string; tx: string } | null>) => void } = {},
): Promise<Ok<Record<string, unknown>> | Fail> {
  const evm = String(input.evm ?? "").toLowerCase();
  const service = String(input.service ?? "");
  const amount = Number(input.amount ?? 1);
  const nonce = Number(input.nonce ?? 0);
  const requestHash = String(input.request ?? "").toLowerCase();
  if (!EVM_RE.test(evm)) return { ok: false, status: 400, detail: "Connect a wallet first." };
  if (!/^[a-z0-9-]{2,32}$/.test(service)) return { ok: false, status: 400, detail: "Unknown service." };
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_PRICE) {
    return { ok: false, status: 400, detail: `A payment is 1 to ${MAX_PRICE} QVUSD.` };
  }
  if (!Number.isInteger(nonce) || nonce < 1) return { ok: false, status: 400, detail: "Payment number is missing." };
  if (!/^[0-9a-f]{96}$/.test(requestHash)) return { ok: false, status: 400, detail: "The request hash must be SHA-384 hex." };
  const pk = fromHex(String(input.publicKeyHex ?? ""));
  const sig = fromHex(String(input.signatureHex ?? ""));
  if (pk.length !== ML_DSA_65.publicKeyBytes || sig.length !== ML_DSA_65.signatureBytes) {
    return { ok: false, status: 400, detail: "Need the ML-DSA-65 key and signature from this browser." };
  }
  const ip = await rateLimit("spend-ip", clientIp(request), deskBypass(request) ? 100_000 : ONBOARD_LIMITS.spendPerIpPerHour, 3_600_000);
  if (!ip.ok) return { ok: false, status: 429, detail: ip.detail };
  const pkKeccak = keccakHex(pk);
  const message = spendMessage({ evm, service, amount, nonce, request: requestHash });
  if (!verifyMlDsa65(sig, utf8(message), pk)) return { ok: false, status: 401, detail: "The lattice signature on this payment did not verify. Nothing was spent.", step: "sign" };
  if (!(await waitLock(`spend:${evm}`, 45_000, 25_000))) return { ok: false, status: 409, detail: "Another payment from this wallet is still going through. Wait a moment.", step: "busy" };
  try {
    // Consensus-node read (not the mirror): the nonce and credit are exact even right after a spend.
    const fresh = await freshGate(evm, { pkFromRelay: true });
    const status = fresh ? null : await walletStatus(evm);
    const chainPk = fresh ? fresh.pkKeccak : status?.pkKeccak ?? "";
    const chainNonce = fresh ? fresh.nonce : status?.gateNonce ?? 0;
    const chainCredit = fresh ? fresh.credit : status?.credit ?? 0;
    if (!chainPk) {
      const moved = await ensureMigrated(evm);
      if (moved) return { ok: false, status: 409, expectedNonce: moved.nonce + 1, detail: `This wallet was moved from the old gate into PQSpendGate2 (credit ${moved.credit}). The page re-signs the payment for the new gate.`, step: "nonce" };
      return { ok: false, status: 409, detail: explainGateRevert("unbound"), step: "bind" };
    }
    if (pkKeccak !== chainPk) {
      return { ok: false, status: 401, detail: "This browser's lattice key is not the one bound to the wallet. Use the browser you set up with.", step: "bind" };
    }
    if (nonce !== chainNonce + 1) {
      return { ok: false, status: 409, expectedNonce: chainNonce + 1, detail: `Payment number ${nonce} is stale; the next one is ${chainNonce + 1}. The page re-signs with the right number.`, step: "nonce" };
    }
    if (chainCredit < amount) {
      return { ok: false, status: 402, detail: `Service credit left: ${chainCredit} QVUSD. This service costs ${amount}. Nothing was spent.`, step: "balance" };
    }
    const authHash = toHex(keccak_256(sig));
    const data = spendCalldata({ user: evm, amount, service, authHash, nonce });
    let spendTx = "";
    let spendDesk = "";
    try {
      // The operator sends it; on a signer failure (key missing or rejected, no HBAR) the backup
      // desk sends the same call. A signer failure never executes, and the nonce makes it once-only.
      const r = await deskExec(GATE_ID, data, 320_000, "qvitrn/gate-spend@2", { forceBackup: forceBackup(request) });
      spendTx = r.id;
      spendDesk = r.desk;
      if (r.status !== "SUCCESS") throw new Error(r.status);
    } catch (err) {
      // A revert means nothing moved. Re-read the gate from a consensus node and say why in words.
      const after = await freshGate(evm);
      const raw = err instanceof Error ? err.message : String(err);
      if (after && after.nonce >= nonce) {
        return { ok: false, status: 409, expectedNonce: after.nonce + 1, detail: `Payment number ${nonce} was used by another tab a moment ago; the next one is ${after.nonce + 1}. Nothing was spent twice.`, step: "nonce" };
      }
      if (after && after.credit < amount) return { ok: false, status: 402, detail: `Service credit left: ${after.credit} QVUSD. Nothing was spent.`, step: "balance" };
      const sim = await ethCall(data).catch(() => ({ ok: true, result: "", revert: "" }));
      const why = !sim.ok && sim.revert ? explainGateRevert(sim.revert) : /REVERT/.test(raw) ? "The gate contract refused this payment (daily cap, replay or a race)." : "The network did not confirm the payment.";
      return { ok: false, status: 409, detail: `${why} Nothing was spent. Press retry.`, step: /REVERT/.test(raw) ? "spend" : "net", spendTx };
    }
    await rememberGate(evm, nonce, chainCredit - amount);
    void sweepIncome();
    const spentRecord = { evm, amount, service, request: requestHash, nonce, spendTx, at: Math.floor(Date.now() / 1000) };
    await sharedSet(`spent:${authHash}`, spentRecord, REFUND_WINDOW_SEC);
    spentMemory.set(authHash, spentRecord);
    const sideP = anchorSide(
      JSON.stringify({ v: SPEND_SCHEMA, evm, service, amount, nonce, request: requestHash, pkKeccak, authHash, sigSha384: createHash("sha384").update(sig).digest("hex"), spendTx }),
    );
    if (opts.deferSide) {
      // The caller (one combined pay-and-seal request) awaits the side-topic receipt in parallel with its own writes.
      opts.deferSide(sideP);
      return { ok: true, spendTx, spendDesk, gate: GATE_ID, authHash, nonce, amount, service, creditLeft: chainCredit - amount, sequence: "", topic: ONBOARD_TOPIC_ID, detail: `Paid ${amount} QVUSD for ${service}.` };
    }
    const anchored = await sideP;
    return {
      ok: true,
      spendTx,
      spendDesk,
      gate: GATE_ID,
      authHash,
      nonce,
      amount,
      service,
      creditLeft: chainCredit - amount,
      sequence: anchored?.sequence ?? "",
      topic: ONBOARD_TOPIC_ID,
      detail: `Paid ${amount} QVUSD for ${service}. The desk checked your ML-DSA-65 signature; the gate checked the key hash, the number and the caps.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 200) : "unknown error";
    return { ok: false, status: 503, detail: `The network did not answer (${msg}). Nothing was spent. Press retry.`, step: "net" };
  } finally {
    unlock(`spend:${evm}`);
  }
}

type SpentRecord = { evm: string; amount: number; service: string; request: string; nonce: number; spendTx: string; at: number };
const gs = globalThis as typeof globalThis & { __qvSpent__?: Map<string, SpentRecord> };
const spentMemory: Map<string, SpentRecord> = (gs.__qvSpent__ ??= new Map());

/** Find a spend receipt for authHash on the side topic (durable fallback for the cache). */
async function spendReceipt(authHash: string, schema: string): Promise<Record<string, unknown> | null> {
  for (const topic of [ONBOARD_TOPIC_ID, ...LEGACY_ONBOARD_TOPICS]) {
    const r = await spendReceiptOn(topic, authHash, schema);
    if (r) return r;
  }
  return null;
}

async function spendReceiptOn(topic: string, authHash: string, schema: string): Promise<Record<string, unknown> | null> {
  const since = (Date.now() / 1000 - REFUND_WINDOW_SEC - 120).toFixed(0);
  let url: string | null = `${MIRROR}/topics/${topic}/messages?timestamp=gte:${since}&limit=100&order=desc`;
  let pages = 0;
  while (url && pages < 5) {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!res?.ok) return null;
    const body = (await res.json()) as { messages?: { message: string; sequence_number: number }[]; links?: { next?: string | null } };
    for (const m of body.messages ?? []) {
      const text = Buffer.from(m.message, "base64").toString("utf8");
      if (!text.startsWith(`{"v":"${schema}"`) || !text.includes(authHash)) continue;
      try {
        return { ...(JSON.parse(text) as Record<string, unknown>), sequence: String(m.sequence_number) };
      } catch {
        return null;
      }
    }
    url = body.links?.next ? `https://testnet.mirrornode.hedera.com${body.links.next}` : null;
    pages += 1;
  }
  return null;
}

/**
 * Cross-instance idempotency for refunds. Each function instance that wants to refund an
 * authorization posts a claim on the side topic and waits until the mirror shows it; the mirror
 * returns messages in consensus order, so every instance sees the same lowest claim and exactly
 * one proceeds. Claims older than 3 minutes are ignored, so a crashed winner cannot block a retry.
 */
const REFUND_CLAIM_SCHEMA = "q-vitrn/refund-claim@1";
async function winRefundClaim(authHash: string): Promise<boolean | null> {
  const claimId = randomBytes(8).toString("hex");
  const mine = await anchorSide(JSON.stringify({ v: REFUND_CLAIM_SCHEMA, authHash, claimId }));
  const mySeq = Number(mine?.sequence ?? 0);
  if (!mySeq) return null;
  const since = (Date.now() / 1000 - 180).toFixed(0);
  for (let attempt = 0; attempt < 15; attempt++) {
    await new Promise((r) => setTimeout(r, 1500));
    const res = await fetch(`${MIRROR}/topics/${ONBOARD_TOPIC_ID}/messages?sequencenumber=lte:${mySeq}&timestamp=gte:${since}&limit=100&order=desc`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!res?.ok) continue;
    const body = (await res.json()) as { messages?: { message: string; sequence_number: number }[] };
    const rows = body.messages ?? [];
    if (!rows.some((m) => m.sequence_number === mySeq)) continue;
    let lowest = mySeq;
    for (const m of rows) {
      const text = Buffer.from(m.message, "base64").toString("utf8");
      if (text.startsWith(`{"v":"${REFUND_CLAIM_SCHEMA}"`) && text.includes(authHash) && m.sequence_number < lowest) lowest = m.sequence_number;
    }
    return lowest === mySeq;
  }
  return null;
}

/**
 * Automatic refund when a paid service refuses after the payment (cap, input, network).
 * Idempotent per payment authorization: one refund per authHash, ever (cache + side-topic
 * receipt + per-instance lock). Only within 30 minutes of the payment, only to the paying
 * wallet, only the amount paid, and at most 20 per wallet per day. The refund re-credits the
 * gate (backed 1:1 by QVUSD the desk moves into the gate first).
 */
export async function refund(
  request: Request,
  input: { evm?: unknown; authHash?: unknown; reason?: unknown },
): Promise<Ok<Record<string, unknown>> | Fail> {
  const evm = String(input.evm ?? "").toLowerCase();
  const authHash = String(input.authHash ?? "").toLowerCase().replace(/^0x/, "");
  const reason = String(input.reason ?? "").slice(0, 160);
  if (!EVM_RE.test(evm) || !/^[0-9a-f]{64}$/.test(authHash)) return { ok: false, status: 400, detail: "Send the wallet and the payment authorization hash." };
  const ipOk = await rateLimit("refund-ip", clientIp(request), 60, 3_600_000);
  if (!ipOk.ok) return { ok: false, status: 429, detail: ipOk.detail };
  if (!lock(`refund:${authHash}`, 120_000)) return { ok: false, status: 409, detail: "This refund is already running.", step: "busy" };
  try {
    const done = (await sharedGet(`refunded:${authHash}`)) as Record<string, unknown> | undefined;
    if (done) return { ok: true, already: true, ...done, detail: "This payment was already refunded. Nothing was sent twice." };
    if (await sharedGet(`seal-paid:${authHash}`)) return { ok: false, status: 409, detail: "This payment produced a seal, so there is nothing to refund." };
    const sealJob = (await sharedGet(`seal-job:${authHash}`)) as { lease?: { until: number } } | undefined;
    if (sealJob?.lease && sealJob.lease.until > Date.now()) return { ok: false, status: 409, detail: "The seal for this payment is still being written. Refund only if it stops.", step: "busy" };
    const priorRefund = await spendReceipt(authHash, REFUND_SCHEMA);
    if (priorRefund) return { ok: true, already: true, refundSequence: priorRefund.sequence, detail: "This payment was already refunded. Nothing was sent twice." };
    let spent: SpentRecord | undefined = spentMemory.get(authHash) ?? ((await sharedGet(`spent:${authHash}`)) as SpentRecord | undefined);
    if (!spent) {
      const receipt = await spendReceipt(authHash, SPEND_SCHEMA);
      if (receipt) spent = { evm: String(receipt.evm), amount: Number(receipt.amount), service: String(receipt.service), request: String(receipt.request), nonce: Number(receipt.nonce), spendTx: String(receipt.spendTx), at: Math.floor(Date.now() / 1000) };
    }
    if (!spent) return { ok: false, status: 404, detail: "No payment with that authorization in the last 30 minutes." };
    if (spent.evm !== evm) return { ok: false, status: 403, detail: "That payment was made by a different wallet." };
    if (Date.now() / 1000 - spent.at > REFUND_WINDOW_SEC) return { ok: false, status: 410, detail: "Refunds are only automatic within 30 minutes of the payment." };
    const perWallet = await rateLimit("refund-evm", evm, ONBOARD_LIMITS.refundsPerWalletPerDay, DAY);
    if (!perWallet.ok) return { ok: false, status: 429, detail: `${perWallet.detail} (automatic refunds per wallet).` };
    const won = await winRefundClaim(authHash);
    if (won === null) return { ok: false, status: 503, detail: "The mirror did not confirm the refund claim in time. Nothing was refunded yet; press retry (it runs at most once).", step: "busy" };
    if (!won) {
      for (let i = 0; i < 8; i++) {
        const other = (await sharedGet(`refunded:${authHash}`)) as Record<string, unknown> | undefined;
        if (other) return { ok: true, already: true, ...other, detail: "This payment was already refunded. Nothing was sent twice." };
        await new Promise((r) => setTimeout(r, 1500));
      }
      return { ok: false, status: 409, detail: "Another request is refunding this payment right now. Nothing is sent twice; check again in a minute.", step: "busy" };
    }
    const doneNow = (await sharedGet(`refunded:${authHash}`)) as Record<string, unknown> | undefined;
    if (doneNow) return { ok: true, already: true, ...doneNow, detail: "This payment was already refunded. Nothing was sent twice." };
    const amount = Math.max(1, Math.min(GATE_MAX_PER_SPEND, Math.floor(spent.amount)));
    // PQSpendGate2 credits the refund from its own spare pool (spend income stays there), once per
    // payment (the ref is checked on chain). Sent by the operator, else the backup desk.
    const refundData = gate2CreditCalldata(evm, amount, gateRef("refund", authHash));
    let credited = await deskExec(GATE_ID, refundData, 220_000, "qvitrn/refund@3", { forceBackup: forceBackup(request) });
    if (credited.status !== "SUCCESS") {
      const sim = await ethCall(refundData).catch(() => null);
      if (!(sim && !sim.ok && sim.revert === "ref")) return { ok: false, status: 502, detail: `The gate credit returned ${credited.status}. Press retry.` };
      credited = { ...credited, status: "SUCCESS", id: `${credited.id} (already credited)` };
    }
    const back = { id: credited.id, desk: credited.desk };
    const result = { refundTransferTx: back.id, refundSource: GATE_ID, refundDesk: back.desk, refundCreditTx: credited.id, amount, service: spent.service };
    await sharedSet(`refunded:${authHash}`, result, 7 * 86400);
    const anchored = await anchorSide(JSON.stringify({ v: REFUND_SCHEMA, evm, authHash, spendTx: spent.spendTx, reason, ...result }));
    // Re-read from a consensus node so every instance shows the refunded credit at once (the
    // equal-nonce overlay would otherwise keep the pre-refund credit for up to 30 s).
    const fresh = await freshGate(evm, { pkFromRelay: true });
    if (!fresh) {
      const st = gateMemory.get(evm);
      if (st) await rememberGate(evm, st.nonce, st.credit + amount);
    }
    return { ok: true, already: false, ...result, refundSequence: anchored?.sequence ?? "", topic: ONBOARD_TOPIC_ID, detail: `Refunded ${amount} QVUSD of credit for ${spent.service} because the service refused after payment.` };
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 200) : "unknown error";
    unlock(`refund:${authHash}`);
    return { ok: false, status: 503, detail: `The refund did not finish (${msg}). Press retry; it runs at most once.` };
  } finally {
    unlock(`refund:${authHash}`);
  }
}

export const GATE_HONESTY =
  "PQSpendGate2 holds the QVUSD behind every credit (it refuses credit it cannot back), credits each starter grant or refund once (on-chain ref) and enforces the bound key hash, a strictly increasing payment number, one use per authorization, a 5 QVUSD per-payment cap and a 60 QVUSD per-day cap. You can withdraw unspent credit at any time. The EVM cannot verify ML-DSA-65: the desk (the operator, or the backup desk if the operator is down) verifies the lattice signature off-chain before it calls the gate, and the signature hash is in the Spent event and the side-topic receipt. Hedera still moves the token with classical keys.";

// ---------------------------------------------------------------------------------------------
// Helpers for two-wallet modes (bridge-fraud, royalty-gate). Additive; nothing above changed.

/** A gate payment this desk made, from this instance or the shared cache only (no mirror wait). */
export async function cachedSpend(authHash: string): Promise<(SpentRecord & { authHash: string }) | null> {
  const h = authHash.toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{64}$/.test(h)) return null;
  const mem = spentMemory.get(h) ?? ((await sharedGet(`spent:${h}`).catch(() => undefined)) as SpentRecord | undefined);
  return mem ? { ...mem, authHash: h } : null;
}

export type SpendRecordView = { evm: string; amount: number; service: string; request: string; nonce: number; spendTx: string; sequence?: string };

/** A gate payment by its authorization hash: this instance, the shared cache, then the side-topic receipt. */
export async function findSpend(authHash: string): Promise<SpendRecordView | null> {
  const h = authHash.toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{64}$/.test(h)) return null;
  const mem = spentMemory.get(h) ?? ((await sharedGet(`spent:${h}`).catch(() => undefined)) as SpentRecord | undefined);
  if (mem) return { evm: mem.evm, amount: mem.amount, service: mem.service, request: mem.request, nonce: mem.nonce, spendTx: mem.spendTx };
  for (let i = 0; i < 4; i++) {
    const r = await spendReceipt(h, SPEND_SCHEMA).catch(() => null);
    if (r) return { evm: String(r.evm), amount: Number(r.amount), service: String(r.service), request: String(r.request), nonce: Number(r.nonce), spendTx: String(r.spendTx), sequence: String(r.sequence ?? "") };
    await new Promise((res) => setTimeout(res, 2500));
  }
  return null;
}

/** Exactly-once across function instances (lowest side-topic claim wins). */
export async function winOnce(kind: string, id: string): Promise<boolean | null> {
  return winRefundClaim(`${kind}:${id}`);
}

/**
 * Pay a small amount of QVUSD to an account from PQFaucet2 (payOut, once per ref, under the per-call
 * and per-day ceilings), not from the operator account. `ref` names the payout (one claim, one offer).
 */
export async function treasuryPay(accountId: string, amount: number, memo: string, ref?: string): Promise<{ ok: boolean; tx: string; status: string; desk?: string }> {
  if (!/^0\.0\.\d+$/.test(accountId) || !Number.isInteger(amount) || amount < 1 || amount > MAX_PRICE) return { ok: false, tx: "", status: "INPUT" };
  const acct = await mirrorJson<{ evm_address?: string }>(`/accounts/${accountId}?transactions=false`);
  // The mirror gives the alias or the long-zero address; fall back to long-zero from the id.
  const to = String(acct?.evm_address ?? "0x" + BigInt(accountId.split(".")[2]).toString(16).padStart(40, "0")).toLowerCase();
  if (!EVM_RE.test(to)) return { ok: false, tx: "", status: "NO_EVM_ADDRESS" };
  const r = await faucetExec(faucetPayOutCalldata(to, amount, faucetRef("payout", ref ?? `${memo}|${accountId}|${Date.now()}`)), 150_000, memo.slice(0, 90));
  return { ok: r.status === "SUCCESS", tx: r.id, status: r.status, desk: r.desk };
}

/** Anchor a JSON note on a topic with the desk's retrying submitter. */
export async function anchorTopic(topicId: string, note: unknown): Promise<{ sequence: string; tx: string }> {
  const r = await deskTopicSubmit(topicId, JSON.stringify(note));
  if (r.status !== "SUCCESS") throw new Error(`topic submit ${r.status}`);
  return { sequence: r.sequence, tx: r.id };
}

/**
 * Pay a demo amount from PQFaucet2 (payOut, at most 5 QVUSD per call, once per ref). Larger amounts
 * are split into several payOuts with refs derived from `ref`; zero pays nothing.
 */
export async function faucetPay(accountId: string, amount: number, memo: string, ref: string): Promise<{ ok: boolean; txs: string[]; status: string; desk?: string }> {
  if (!/^0\.0\.\d+$/.test(accountId) || !Number.isInteger(amount) || amount < 0) return { ok: false, txs: [], status: "INPUT" };
  if (amount === 0) return { ok: true, txs: [], status: "NOTHING" };
  const acct = await mirrorJson<{ evm_address?: string }>(`/accounts/${accountId}?transactions=false`);
  const to = String(acct?.evm_address ?? "0x" + BigInt(accountId.split(".")[2]).toString(16).padStart(40, "0")).toLowerCase();
  if (!EVM_RE.test(to)) return { ok: false, txs: [], status: "NO_EVM_ADDRESS" };
  const txs: string[] = [];
  let desk = "";
  for (let left = amount, i = 0; left > 0; i++) {
    const part = Math.min(5, left);
    const data = faucetPayOutCalldata(to, part, faucetRef("payout", `${ref}#${i}`));
    let r = await faucetExec(data, 150_000, memo.slice(0, 90));
    if (r.status !== "SUCCESS") {
      const sim = await ethCall(data, FAUCET_EVM).catch(() => null);
      if (sim && !sim.ok && sim.revert === "ref") r = { ...r, status: "SUCCESS", id: `${r.id} (already paid)` };
      else return { ok: false, txs, status: sim && !sim.ok && sim.revert ? sim.revert : r.status, desk: r.desk };
    }
    txs.push(r.id);
    desk = r.desk;
    left -= part;
  }
  return { ok: true, txs, status: "SUCCESS", desk };
}
