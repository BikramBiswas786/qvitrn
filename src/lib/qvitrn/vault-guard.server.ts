import { OPERATOR_ID } from "./constants";
import { VAULT_CHUNK_BYTES, VAULT_DESK_COPY_MAX } from "./vault-core.mjs";
import { sharedGet, sharedSet } from "./rate-limit.server";
import { claimDecision, parseClaimMemo, vaultClaimMemo, type Claim } from "./vault-claim.mjs";
import { canonicalPayTx } from "./vault-pay.mjs";

export { VAULT_MEMO_PREFIX } from "./vault-claim.mjs";

/**
 * Spend guard for the paid Hedera copy of a vault package.
 *
 * The user pays 1 HBAR. The desk pays the network fees: about 0.83 HBAR to create the file and
 * about 6.5 HBAR per 4,096-byte append on testnet (measured Nov 14 2026, the same at 30 and 90 days
 * of expiry). So:
 * - a payment is named by one canonical Hedera transaction id (0.0.x@s.nnnnnnnnn), whatever spelling
 *   the client sent, and that id opens at most one file, recorded at begin in the FILECREATE memo;
 * - the memo also carries the declared package size and a package-hash prefix, and appends stop at
 *   the declared size, so the desk cost of a claim is fixed when the claim is made;
 * - the reserve is checked at begin for the whole declared size and again before every append for
 *   what is left;
 * - the desk opens a few paid files a day.
 * Claims come from the public mirror, which every server instance shares.
 */

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
export const VAULT_CREATE_HBAR = 0.9;
export const VAULT_APPEND_HBAR = 6.6;
export const VAULT_STORE_DAILY = Math.max(0, Number(process.env.VAULT_STORE_DAILY ?? 4) || 0);
export const VAULT_RESERVE_HBAR = Math.max(0, Number(process.env.VAULT_RESERVE_HBAR ?? 60) || 0);
/** A payment older than this does not open a file, so the claim lookup window below covers every live payment. */
export const VAULT_PAY_MAX_AGE_SEC = 7 * 86400;
const CLAIM_WINDOW_SEC = VAULT_PAY_MAX_AGE_SEC + 86400;

export function vaultPieces(bytes: number): number {
  return Math.max(0, Math.ceil(Math.max(0, bytes) / VAULT_CHUNK_BYTES));
}

export function vaultCopyCostHbar(bytes: number): number {
  return Math.round((VAULT_CREATE_HBAR + Math.max(1, vaultPieces(bytes)) * VAULT_APPEND_HBAR) * 10) / 10;
}

type Creates = { claims: Claim[]; ok: boolean };

const legacyCanon: Map<string, string> = new Map();

/** 1a43d1e wrote the raw 0x hash into the memo. Resolve it to the canonical tx id so every spelling matches. */
async function resolveLegacy(claim: Claim): Promise<Claim> {
  if (!claim.legacy || !/^0x[0-9a-f]{64}$/.test(claim.pay)) return claim;
  let canon = legacyCanon.get(claim.pay) ?? "";
  if (!canon) {
    const row = (await fetch(`${MIRROR}/contracts/results/${claim.pay}`, { signal: AbortSignal.timeout(8_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)) as { timestamp?: string } | null;
    if (row?.timestamp) {
      const txs = (await fetch(`${MIRROR}/transactions?timestamp=${row.timestamp}`, { signal: AbortSignal.timeout(8_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)) as { transactions?: Array<{ transaction_id?: string }> } | null;
      canon = canonicalPayTx(String(txs?.transactions?.[0]?.transaction_id ?? ""));
      if (canon) legacyCanon.set(claim.pay, canon);
    }
  }
  return canon ? { ...claim, raw: claim.pay, pay: canon } : claim;
}

async function recentClaims(windowSec = CLAIM_WINDOW_SEC): Promise<Creates> {
  const since = Math.floor(Date.now() / 1000) - windowSec;
  let url: string | null = `${MIRROR}/transactions?account.id=${OPERATOR_ID}&transactiontype=FILECREATE&result=success&timestamp=gt:${since}&order=desc&limit=100`;
  const claims: Claim[] = [];
  for (let page = 0; url && page < 10; page += 1) {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!res?.ok) return { claims, ok: false };
    const body = (await res.json()) as { transactions?: Array<{ memo_base64?: string; entity_id?: string; consensus_timestamp?: string }>; links?: { next?: string | null } };
    for (const t of body.transactions ?? []) {
      const memo = Buffer.from(t.memo_base64 ?? "", "base64").toString("utf8");
      const claim = parseClaimMemo(memo, String(t.entity_id ?? ""), Number(String(t.consensus_timestamp ?? "0").split(".")[0]));
      if (claim) claims.push(claim);
    }
    url = body.links?.next ? `https://testnet.mirrornode.hedera.com${body.links.next}` : null;
  }
  return { claims: await Promise.all(claims.map(resolveLegacy)), ok: true };
}

async function operatorHbar(): Promise<number | null> {
  const res = await fetch(`${MIRROR}/balances?account.id=${OPERATOR_ID}`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!res?.ok) return null;
  const body = (await res.json()) as { balances?: Array<{ balance?: number }> };
  const tiny = body.balances?.[0]?.balance;
  return typeof tiny === "number" ? tiny / 1e8 : null;
}

const g = globalThis as typeof globalThis & { __qvVaultBegin__?: Map<string, number>; __qvVaultFile__?: Map<string, Claim> };
const inflight: Map<string, number> = (g.__qvVaultBegin__ ??= new Map());
const fileClaims: Map<string, Claim> = (g.__qvVaultFile__ ??= new Map());

function dayKey(): string {
  return `vault-day:${new Date().toISOString().slice(0, 10)}`;
}

async function storesToday(claims: Claim[]): Promise<number> {
  const since = Math.floor(Date.now() / 1000) - 86400;
  const mirrorCount = claims.filter((c) => c.at >= since).length;
  const shared = Number((await sharedGet(dayKey())) ?? 0) || 0;
  return Math.max(mirrorCount, shared);
}

export type CopyGate = {
  open: boolean;
  detail: string;
  deskCopyMax: number;
  storesToday: number | null;
  storeDailyCap: number;
  reserveHbar: number;
  operatorHbar: number | null;
  costHbar: number;
  maxOpenBytes: number;
};

/** Read-only view for the page before it asks for 1 HBAR. */
export async function vaultCopyGate(bytes = VAULT_DESK_COPY_MAX, known?: Creates): Promise<CopyGate> {
  const [creates, balance] = await Promise.all([known ?? recentClaims(), operatorHbar()]);
  const today = creates.ok ? await storesToday(creates.claims) : null;
  const room = balance === null ? 0 : balance - VAULT_RESERVE_HBAR - VAULT_CREATE_HBAR;
  const maxPieces = Math.max(0, Math.min(vaultPieces(VAULT_DESK_COPY_MAX), Math.floor(room / VAULT_APPEND_HBAR)));
  const base = {
    deskCopyMax: VAULT_DESK_COPY_MAX,
    storesToday: today,
    storeDailyCap: VAULT_STORE_DAILY,
    reserveHbar: VAULT_RESERVE_HBAR,
    operatorHbar: balance,
    costHbar: vaultCopyCostHbar(Number.isFinite(bytes) ? bytes : VAULT_DESK_COPY_MAX),
    maxOpenBytes: maxPieces * VAULT_CHUNK_BYTES,
  };
  if (!Number.isInteger(bytes) || bytes < 1 || bytes > VAULT_DESK_COPY_MAX) {
    return { ...base, open: false, detail: `The desk-paid Hedera copy takes a sealed package of 1 to ${VAULT_DESK_COPY_MAX.toLocaleString("en-US")} bytes. Keep the .qvault.` };
  }
  if (!creates.ok || balance === null || today === null) return { ...base, open: false, detail: "The mirror did not answer, so the desk will not open a file now. Try again in a minute. Do not pay yet." };
  if (today >= VAULT_STORE_DAILY) {
    return { ...base, open: false, detail: `The desk has opened ${today} paid Hedera copies in the last 24 hours, which is its cap. Keep the .qvault and try tomorrow. Do not pay now.` };
  }
  if (balance - base.costHbar < VAULT_RESERVE_HBAR) {
    return {
      ...base,
      open: false,
      detail: `A ${bytes.toLocaleString("en-US")}-byte copy costs the desk about ${base.costHbar} HBAR in network fees and the operator holds ${balance.toFixed(1)} HBAR with a ${VAULT_RESERVE_HBAR} HBAR reserve, so it can open copies up to ${base.maxOpenBytes.toLocaleString("en-US")} bytes now. Keep the .qvault. Do not pay now.`,
    };
  }
  return { ...base, open: true, detail: `Open. About ${base.costHbar} HBAR of desk fees for this size.` };
}

export type BeginClaim = { ok: true; existing?: string; memo: string } | { ok: false; retry: boolean; status: number; detail: string };

/**
 * One file per payment, keyed on the canonical payment id (and, for 1a43d1e claims, the raw hash).
 * A repeat begin for the same package and size resumes that file. Anything else is refused.
 */
export async function claimVaultBegin(input: { payTx: string; payHash: string; payAt: number; packSha: string; bytes: number }): Promise<BeginClaim> {
  const payTx = input.payTx.toLowerCase();
  const raw = input.payHash.toLowerCase();
  if (!/^0\.0\.[1-9]\d*@\d+\.\d{9}$/.test(payTx)) {
    return { ok: false, retry: true, status: 202, detail: "The mirror has not listed this payment's transfer list yet, so it has no transaction id. Wait a few seconds. Do not pay again." };
  }
  if (!Number.isInteger(input.bytes) || input.bytes < 1 || input.bytes > VAULT_DESK_COPY_MAX) {
    return { ok: false, retry: false, status: 413, detail: `Declare the sealed package size, 1 to ${VAULT_DESK_COPY_MAX} bytes.` };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!input.payAt || nowSec - input.payAt > VAULT_PAY_MAX_AGE_SEC) {
    return { ok: false, retry: false, status: 410, detail: "That payment is older than 7 days, so it does not open a new file." };
  }
  const creates = await recentClaims();
  if (!creates.ok) return { ok: false, retry: true, status: 202, detail: "The mirror did not answer. Wait a few seconds. Do not pay again." };
  const decision = claimDecision(creates.claims, { payTx, payHash: raw, packSha: input.packSha, bytes: input.bytes });
  if (decision.kind === "resume") {
    const prior = creates.claims.find((c) => c.fileId === decision.fileId);
    if (prior) fileClaims.set(prior.fileId, prior);
    return { ok: true, existing: decision.fileId, memo: "" };
  }
  if (decision.kind === "taken") {
    return { ok: false, retry: false, status: 409, detail: `This payment already opened file ${decision.fileId}${decision.legacy ? "" : " for another package or size"}. One payment opens one file.` };
  }
  const key = `vault-begin:${payTx}`;
  const now = Date.now();
  const held = Math.max(inflight.get(key) ?? 0, Number((await sharedGet(key)) ?? 0) || 0);
  if (held && now - held < 600_000) return { ok: false, retry: true, status: 202, detail: "This payment is already opening a file. Wait a few seconds. Do not pay again." };
  inflight.set(key, now);
  await sharedSet(key, now, 900);
  const gate = await vaultCopyGate(input.bytes, creates);
  if (!gate.open) {
    inflight.delete(key);
    await sharedSet(key, 0, 1);
    return { ok: false, retry: false, status: 429, detail: `${gate.detail} This 1 HBAR is not marked used, so Store without paying works later.` };
  }
  await sharedSet(dayKey(), (Number((await sharedGet(dayKey())) ?? 0) || 0) + 1, 2 * 86400);
  return { ok: true, memo: vaultClaimMemo(payTx, input.bytes, input.packSha) };
}

/** Keep the claim for a file the desk just opened, so appends do not wait for the mirror. */
export async function rememberFileClaim(fileId: string, memo: string): Promise<void> {
  const claim = parseClaimMemo(memo, fileId, Math.floor(Date.now() / 1000));
  if (!claim) return;
  fileClaims.set(fileId, claim);
  await sharedSet(`vault-file:${fileId}`, memo, CLAIM_WINDOW_SEC);
}

async function claimForFile(fileId: string): Promise<Claim | null | "unread"> {
  const local = fileClaims.get(fileId);
  if (local) return local;
  const memo = await sharedGet(`vault-file:${fileId}`);
  if (typeof memo === "string") {
    const claim = parseClaimMemo(memo, fileId, 0);
    if (claim) {
      fileClaims.set(fileId, claim);
      return claim;
    }
  }
  const creates = await recentClaims();
  if (!creates.ok) return "unread";
  const found = creates.claims.find((c) => c.fileId === fileId) ?? null;
  if (found) fileClaims.set(fileId, found);
  return found;
}

export type AppendGate = { ok: true; max: number } | { ok: false; retry: boolean; status: number; detail: string };

/**
 * Before an append: the file must be a claim of this payment, the append must stay inside the declared
 * size, and the operator must keep its reserve after the pieces still to write.
 */
export async function vaultAppendGate(input: { fileId: string; payTx: string; payHash: string; size: number; chunkLength: number; finishing?: boolean }): Promise<AppendGate> {
  const claim = await claimForFile(input.fileId);
  if (claim === "unread") return { ok: false, retry: true, status: 202, detail: "The mirror did not answer. Wait a few seconds." };
  if (!claim) return { ok: false, retry: true, status: 202, detail: "The mirror does not list this file's claim yet. Wait a few seconds." };
  const payTx = input.payTx.toLowerCase();
  const raw = input.payHash.toLowerCase();
  if (claim.pay !== payTx && (raw === "account" || (claim.pay !== raw && claim.raw !== raw))) return { ok: false, retry: false, status: 403, detail: "This file was opened by a different payment." };
  if (input.finishing) return { ok: true, max: claim.bytes };
  if (!Number.isInteger(input.size) || input.size + input.chunkLength > claim.bytes) {
    return { ok: false, retry: false, status: 413, detail: `This file was declared as ${claim.bytes} bytes. The append would pass it.` };
  }
  const balance = await operatorHbar();
  if (balance === null) return { ok: false, retry: true, status: 202, detail: "The mirror did not answer. Wait a few seconds." };
  const remaining = vaultPieces(claim.bytes - input.size) * VAULT_APPEND_HBAR;
  if (balance - remaining < VAULT_RESERVE_HBAR) {
    return { ok: false, retry: false, status: 429, detail: `The operator holds ${balance.toFixed(1)} HBAR and the rest of this file costs about ${remaining.toFixed(1)} HBAR, which would cross the ${VAULT_RESERVE_HBAR} HBAR reserve. The copy is paused. Keep the .qvault.` };
  }
  return { ok: true, max: claim.bytes };
}

/** Used-payment view for the account scan: a payment claimed for another package counts as used. */
export async function claimedElsewhere(ids: string[], packSha: string): Promise<{ file: string; detail: string } | null> {
  const want = new Set(ids.map((x) => x.toLowerCase()).filter(Boolean));
  if (!want.size) return null;
  const creates = await recentClaims();
  if (!creates.ok) {
    const err = new Error("The mirror did not answer.") as Error & { mirrorUnread?: boolean };
    err.mirrorUnread = true;
    throw err;
  }
  const hit = creates.claims.find((c) => want.has(c.pay) || (c.raw !== undefined && want.has(c.raw)));
  if (!hit) return null;
  if (!hit.legacy && hit.sha16 === packSha.slice(0, 16)) return null;
  return { file: hit.fileId, detail: `That payment already opened file ${hit.fileId} for another package. One payment opens one file.` };
}

const g2 = globalThis as typeof globalThis & { __qvOpFiles__?: { ids: Set<string>; after: string; at: number } };
const opFiles = (g2.__qvOpFiles__ ??= { ids: new Set<string>(), after: "0", at: 0 });

/**
 * File ids this operator created (vault packages, and a few older desk files). The list is short
 * (87 on Nov 14 2026) and only grows, so it is read once and then only newer entries are fetched.
 */
export async function operatorFile(fileId: string): Promise<boolean | null> {
  if (opFiles.ids.has(fileId)) return true;
  if (Date.now() - opFiles.at < 15_000) return false;
  // Newest first: the mirror pages an ascending query in 60-day windows from the epoch.
  const bound = opFiles.after === "0" ? "" : `&timestamp=gt:${opFiles.after}`;
  let url: string | null = `${MIRROR}/transactions?account.id=${OPERATOR_ID}&transactiontype=FILECREATE&result=success&order=desc&limit=100${bound}`;
  let newest = opFiles.after;
  for (let page = 0; url && page < 20; page += 1) {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!res?.ok) return null;
    const body = (await res.json()) as { transactions?: Array<{ entity_id?: string; consensus_timestamp?: string }>; links?: { next?: string | null } };
    for (const t of body.transactions ?? []) {
      if (t.entity_id) opFiles.ids.add(t.entity_id);
      if (t.consensus_timestamp && t.consensus_timestamp > newest) newest = t.consensus_timestamp;
    }
    url = body.links?.next ? `https://testnet.mirrornode.hedera.com${body.links.next}` : null;
  }
  if (url) return null;
  opFiles.after = newest;
  opFiles.at = Date.now();
  return opFiles.ids.has(fileId);
}

/**
 * Every file read is a FileContentsQuery the operator pays the node for (about 0.57 HBAR for a 32 KB
 * package, measured Nov 14 2026). Those payments are CRYPTOTRANSFERs from the operator to a node
 * account, so the mirror gives a durable count shared by every instance.
 */
export const VAULT_READS_HOURLY = Math.max(0, Number(process.env.VAULT_READS_HOURLY ?? 6) || 0);
export const VAULT_READS_DAILY = Math.max(0, Number(process.env.VAULT_READS_DAILY ?? 30) || 0);
// File reads of a vault package cost 0.2 HBAR or more; the desk's other queries (about 0.06 HBAR) are not counted.
const QUERY_MIN_TINYBAR = 20_000_000;
const g3 = globalThis as typeof globalThis & { __qvReadCount__?: { at: number; hour: number; day: number } };

async function deskQueryPayments(): Promise<{ hour: number; day: number } | null> {
  const memo = g3.__qvReadCount__;
  if (memo && Date.now() - memo.at < 10_000) return memo;
  const now = Math.floor(Date.now() / 1000);
  let url: string | null = `${MIRROR}/transactions?account.id=${OPERATOR_ID}&transactiontype=CRYPTOTRANSFER&result=success&timestamp=gt:${now - 86400}&order=desc&limit=100`;
  let hour = 0;
  let day = 0;
  for (let page = 0; url && page < 15; page += 1) {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!res?.ok) return null;
    const body = (await res.json()) as { transactions?: Array<{ transaction_id?: string; consensus_timestamp?: string; transfers?: Array<{ account?: string; amount?: number }> }>; links?: { next?: string | null } };
    for (const t of body.transactions ?? []) {
      if (!String(t.transaction_id ?? "").startsWith(`${OPERATOR_ID}-`)) continue;
      const toNode = (t.transfers ?? []).some((x) => /^0\.0\.([3-9]|[1-3]\d)$/.test(String(x.account)) && Number(x.amount) >= QUERY_MIN_TINYBAR);
      if (!toNode) continue;
      day += 1;
      if (Number(String(t.consensus_timestamp ?? "0").split(".")[0]) > now - 3600) hour += 1;
    }
    url = body.links?.next ? `https://testnet.mirrornode.hedera.com${body.links.next}` : null;
  }
  if (url) return null;
  const out = { at: Date.now(), hour, day };
  g3.__qvReadCount__ = out;
  return out;
}

/** `unseen` = reads this instance paid for in the last 90 s that the mirror may not list yet (counted twice at worst: stricter). */
export async function vaultReadGate(unseen = 0): Promise<{ ok: true } | { ok: false; status: number; detail: string }> {
  const n = await deskQueryPayments();
  if (!n) return { ok: false, status: 503, detail: "The mirror did not answer, so the desk will not pay for a file read now. Try again in a minute." };
  const hour = n.hour + unseen;
  const day = n.day + unseen;
  if (hour >= VAULT_READS_HOURLY || day >= VAULT_READS_DAILY) {
    return { ok: false, status: 429, detail: `The desk has paid for ${hour} Hedera file reads in the last hour and ${day} in 24 hours (caps ${VAULT_READS_HOURLY} and ${VAULT_READS_DAILY}). Each read costs the desk HBAR. Open the .qvault you downloaded, or try later.` };
  }
  return { ok: true };
}

/** Predicate notes are main-topic writes at operator cost. Counted on the mirror over the last hour. */
export const VAULT_PREDICATES_HOURLY = Math.max(0, Number(process.env.VAULT_PREDICATES_HOURLY ?? 10) || 0);
export const VAULT_PREDICATES_PER_ACCOUNT_HOURLY = 2;

export async function vaultPredicateGate(topicId: string, payer: string): Promise<{ ok: true } | { ok: false; status: number; detail: string }> {
  const since = Math.floor(Date.now() / 1000) - 3600;
  let url: string | null = `${MIRROR}/topics/${topicId}/messages?timestamp=gte:${since}&order=desc&limit=100`;
  let all = 0;
  let mine = 0;
  for (let page = 0; url && page < 10; page += 1) {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!res?.ok) return { ok: false, status: 503, detail: "The mirror did not answer. Nothing was written." };
    const body = (await res.json()) as { messages?: Array<{ message?: string }>; links?: { next?: string | null } };
    for (const m of body.messages ?? []) {
      const text = Buffer.from(m.message ?? "", "base64").toString("utf8");
      if (!text.startsWith('{"v":"q-vitrn/vault-predicate@1"')) continue;
      all += 1;
      if (text.includes(`"account":"${payer}"`)) mine += 1;
    }
    url = body.links?.next ? `https://testnet.mirrornode.hedera.com${body.links.next}` : null;
  }
  if (url) return { ok: false, status: 503, detail: "The mirror is behind. Nothing was written." };
  if (all >= VAULT_PREDICATES_HOURLY) return { ok: false, status: 429, detail: `The desk has written ${all} predicate notes in the last hour, which is its cap. Nothing was written. Try later.` };
  if (mine >= VAULT_PREDICATES_PER_ACCOUNT_HOURLY) return { ok: false, status: 429, detail: `This account wrote ${mine} predicate notes in the last hour. Nothing was written. Try later.` };
  return { ok: true };
}
