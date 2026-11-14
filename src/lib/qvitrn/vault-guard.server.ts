import { OPERATOR_ID } from "./constants";
import { VAULT_CHUNK_BYTES, VAULT_DESK_COPY_MAX } from "./vault-core.mjs";
import { sharedGet, sharedSet } from "./rate-limit.server";

/**
 * Spend guard for the paid Hedera copy of a vault package.
 *
 * The user pays 1 HBAR. The desk pays the network fees: about 0.83 HBAR to create the file and
 * about 6.5 HBAR per 4,096-byte append on testnet (measured Nov 14 2026, the same at 30 and 90 days
 * of expiry). So a copy is capped in bytes, a payment opens one file, the desk opens a few files a
 * day, and the copy stops while the operator balance is near its reserve. Counts come from the
 * public mirror, which every server instance shares.
 */

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
export const VAULT_MEMO_PREFIX = "qv-vault ";
export const VAULT_CREATE_HBAR = 0.9;
export const VAULT_APPEND_HBAR = 6.6;
export const VAULT_STORE_DAILY = Math.max(0, Number(process.env.VAULT_STORE_DAILY ?? 4) || 0);
export const VAULT_RESERVE_HBAR = Math.max(0, Number(process.env.VAULT_RESERVE_HBAR ?? 60) || 0);

export function vaultCopyCostHbar(bytes: number): number {
  const pieces = Math.max(1, Math.ceil(Math.max(1, bytes) / VAULT_CHUNK_BYTES));
  return Math.round((VAULT_CREATE_HBAR + pieces * VAULT_APPEND_HBAR) * 10) / 10;
}

export function vaultBeginMemo(payHash: string): string {
  return `${VAULT_MEMO_PREFIX}${payHash.toLowerCase()}`.slice(0, 100);
}

type Created = { memo: string; fileId: string; at: number };

async function recentCreates(windowSec = 86400): Promise<Created[] | null> {
  const since = Math.floor(Date.now() / 1000) - windowSec;
  let url: string | null = `${MIRROR}/transactions?account.id=${OPERATOR_ID}&transactiontype=FILECREATE&result=success&timestamp=gt:${since}&order=desc&limit=100`;
  const out: Created[] = [];
  for (let page = 0; url && page < 5; page += 1) {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!res?.ok) return null;
    const body = (await res.json()) as { transactions?: Array<{ memo_base64?: string; entity_id?: string; consensus_timestamp?: string }>; links?: { next?: string | null } };
    for (const t of body.transactions ?? []) {
      const memo = Buffer.from(t.memo_base64 ?? "", "base64").toString("utf8");
      if (memo.startsWith(VAULT_MEMO_PREFIX)) out.push({ memo, fileId: String(t.entity_id ?? ""), at: Number(t.consensus_timestamp ?? 0) });
    }
    url = body.links?.next ? `https://testnet.mirrornode.hedera.com${body.links.next}` : null;
  }
  return out;
}

async function operatorHbar(): Promise<number | null> {
  const res = await fetch(`${MIRROR}/balances?account.id=${OPERATOR_ID}`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!res?.ok) return null;
  const body = (await res.json()) as { balances?: Array<{ balance?: number }> };
  const tiny = body.balances?.[0]?.balance;
  return typeof tiny === "number" ? tiny / 1e8 : null;
}

export type CopyGate = {
  open: boolean;
  detail: string;
  deskCopyMax: number;
  storesToday: number | null;
  storeDailyCap: number;
  reserveHbar: number;
  operatorHbar: number | null;
};

/** Read-only view for the page before it asks for 1 HBAR. */
export async function vaultCopyGate(bytes = VAULT_DESK_COPY_MAX): Promise<CopyGate> {
  const [creates, balance] = await Promise.all([recentCreates(), operatorHbar()]);
  const base = { deskCopyMax: VAULT_DESK_COPY_MAX, storesToday: creates ? creates.length : null, storeDailyCap: VAULT_STORE_DAILY, reserveHbar: VAULT_RESERVE_HBAR, operatorHbar: balance };
  if (!Number.isInteger(bytes) || bytes < 1 || bytes > VAULT_DESK_COPY_MAX) {
    return { ...base, open: false, detail: `The desk-paid Hedera copy takes a sealed package up to ${VAULT_DESK_COPY_MAX.toLocaleString("en-US")} bytes. Keep the .qvault.` };
  }
  if (!creates || balance === null) return { ...base, open: false, detail: "The mirror did not answer, so the desk will not open a file now. Try again in a minute. Do not pay yet." };
  if (creates.length >= VAULT_STORE_DAILY) {
    return { ...base, open: false, detail: `The desk has opened ${creates.length} paid Hedera copies in the last 24 hours, which is its cap. Keep the .qvault and try tomorrow. Do not pay now.` };
  }
  const cost = vaultCopyCostHbar(bytes);
  if (balance - cost < VAULT_RESERVE_HBAR) {
    return { ...base, open: false, detail: `This copy costs the desk about ${cost} HBAR in network fees and the operator holds ${balance.toFixed(1)} HBAR with a ${VAULT_RESERVE_HBAR} HBAR reserve. The paid copy is paused until the operator is refilled. Keep the .qvault. Do not pay now.` };
  }
  return { ...base, open: true, detail: `Open. About ${cost} HBAR of desk fees for this size.` };
}

const g = globalThis as typeof globalThis & { __qvVaultBegin__?: Map<string, number> };
const inflight: Map<string, number> = (g.__qvVaultBegin__ ??= new Map());

export type BeginClaim = { ok: true; existing?: string } | { ok: false; retry: boolean; detail: string };

/**
 * One file per payment. If the mirror already lists a FILECREATE with this payment's memo, return
 * that file so the client resumes it. Otherwise hold a short lock and apply the copy gate.
 */
export async function claimVaultBegin(payHash: string, bytes: number): Promise<BeginClaim> {
  const memo = vaultBeginMemo(payHash);
  const creates = await recentCreates(4 * 86400);
  if (!creates) return { ok: false, retry: true, detail: "The mirror did not answer. Wait a few seconds. Do not pay again." };
  const prior = creates.find((c) => c.memo === memo);
  if (prior?.fileId) return { ok: true, existing: prior.fileId };
  const key = `vault-begin:${memo}`;
  const now = Date.now();
  const held = inflight.get(key) ?? Number((await sharedGet(key)) ?? 0);
  if (held && now - held < 120_000) return { ok: false, retry: true, detail: "This payment is already opening a file. Wait a few seconds. Do not pay again." };
  inflight.set(key, now);
  await sharedSet(key, now, 180);
  const gate = await vaultCopyGate(bytes);
  if (!gate.open) {
    inflight.delete(key);
    await sharedSet(key, 0, 1);
    return { ok: false, retry: false, detail: `${gate.detail} This 1 HBAR is not marked used, so Store without paying works later.` };
  }
  return { ok: true };
}
