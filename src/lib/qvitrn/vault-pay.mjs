/**
 * Match a 1 HBAR vault-store payment on the Hedera mirror.
 *
 * A browser wallet sends HBAR with eth_sendTransaction. The mirror lists that
 * as ETHEREUMTRANSACTION, and contracts/results.from is the JSON-RPC relay,
 * not the user. The user's account is the one that lost the HBAR in transfers.
 * Looking only for CRYPTOTRANSFER, or requiring from === the user, misses a
 * payment that already succeeded.
 */

export const VAULT_PAY_TINYBARS = 100_000_000;
export const VAULT_OPERATOR_ID = "0.0.10015230";
export const VAULT_OPERATOR_EVM = "0x620b69e63699edf397146d1306e38fc9f289f981";

const HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const AT_RE = /^0\.0\.[1-9]\d*@\d+\.\d+$/;
const DASH_RE = /^(0\.0\.[1-9]\d*)-(\d+)-(\d+)$/;

/** @param {unknown} message */
function decodeVaultNote(message) {
  try {
    const note = JSON.parse(Buffer.from(String(message ?? ""), "base64").toString("utf8"));
    if (!note || typeof note.v !== "string" || !note.v.startsWith("q-vitrn/vault@") || !note.file) return null;
    return note;
  } catch {
    return null;
  }
}

/** @param {unknown} link */
function noteNextPath(link) {
  if (!link) return "";
  const path = String(link).replace(/^https?:\/\/[^/]+/, "").replace(/^\/api\/v1/, "");
  return path.startsWith("/topics/") ? path : "";
}

/**
 * @typedef {{ ok: true, payTx: string, at: number, via: string }
 *   | { ok: false, retry: boolean, detail: string, file?: string, claimedFile?: string }} VaultPayment
 * @typedef {(path: string) => Promise<any>} MirrorFn
 * @typedef {Map<string, unknown>} NoteCache
 */

/**
 * @param {NoteCache} cache
 * @param {any} row
 */
function indexNote(cache, row) {
  const seq = Number(row && row.sequence_number);
  if (Number.isFinite(seq) && seq > Number(cache.get("__seq") ?? 0)) cache.set("__seq", seq);
  const note = decodeVaultNote(row && row.message);
  if (!note) return;
  const file = String(note.file);
  cache.set(`file:${file}`, file);
  if (note.pay) cache.set(String(note.pay), file);
  if (note.payTx) {
    cache.set(String(note.payTx), file);
    const canon = canonicalPayTx(String(note.payTx));
    if (canon) cache.set(canon, file);
  }
}

/**
 * The file id already stored for one of these payment ids.
 * One mirror page is not enough: sequence 899 sits behind newer notes.
 * The first call walks the topic newest-first. After a complete walk the cache keeps the highest
 * sequence seen, and every later call reads only messages after it, so a note written after the
 * walk is still found. A mirror error throws { mirrorUnread: true }. A miss must not be treated as unused.
 * @param {MirrorFn} mirror
 * @param {string} topicId
 * @param {string[]} ids
 * @param {{ cache?: NoteCache, pageLimit?: number }} [opts]
 * @returns {Promise<string | null>}
 */
export async function scanVaultNotes(mirror, topicId, ids, opts = {}) {
  const want = (ids ?? []).map(String).filter(Boolean);
  const cache = opts.cache instanceof Map ? opts.cache : new Map();
  const hit = () => {
    for (const id of want) if (cache.has(id)) return String(cache.get(id));
    return null;
  };
  const unread = () => {
    const err = /** @type {Error & { mirrorUnread?: boolean }} */ (new Error("The mirror did not answer."));
    err.mirrorUnread = true;
    return err;
  };
  const pageLimit = Number(opts.pageLimit ?? 80);
  if (cache.get("__complete") === true) {
    let path = `/topics/${topicId}/messages?sequencenumber=gt:${Number(cache.get("__seq") ?? 0)}&limit=100&order=asc`;
    for (let page = 0; page < pageLimit && path; page++) {
      const body = await mirror(path);
      if (!body || body.__error) throw unread();
      for (const row of Array.isArray(body.messages) ? body.messages : []) indexNote(cache, row);
      path = noteNextPath(body.links && body.links.next);
    }
    return hit();
  }
  const found = hit();
  if (found) return found;
  let path = `/topics/${topicId}/messages?limit=100&order=desc`;
  for (let page = 0; page < pageLimit && path; page++) {
    const body = await mirror(path);
    if (!body || body.__error) throw unread();
    for (const row of Array.isArray(body.messages) ? body.messages : []) indexNote(cache, row);
    const next = noteNextPath(body.links && body.links.next);
    if (!next) {
      cache.set("__complete", true);
      return hit();
    }
    const early = hit();
    if (early) return early;
    path = next;
  }
  return hit();
}

/**
 * One spelling for a Hedera transaction id: 0.0.x@seconds.nanos with nine nanosecond digits.
 * Accepts 0.0.x@s.n and the mirror's 0.0.x-s-n. Anything else gives "".
 * @param {string} id
 */
export function canonicalPayTx(id) {
  const text = String(id ?? "").trim();
  const at = /^(0\.0\.[1-9]\d*)@(\d+)\.(\d{1,9})$/.exec(text);
  const dash = /^(0\.0\.[1-9]\d*)-(\d+)-(\d{1,9})$/.exec(text);
  const m = at ?? dash;
  if (!m) return "";
  return `${m[1]}@${String(Number(m[2]))}.${m[3].padStart(9, "0")}`;
}

/** @param {unknown} transactionId */
export function hederaAtId(transactionId) {
  const match = DASH_RE.exec(String(transactionId ?? ""));
  if (!match) return "";
  return canonicalPayTx(`${match[1]}@${match[2]}.${match[3]}`);
}

/** @param {string} payHash */
export function mirrorTxPath(payHash) {
  const at = AT_RE.exec(payHash);
  if (at) {
    const [account, rest] = payHash.split("@");
    const [seconds, nanos] = rest.split(".");
    return `${account}-${seconds}-${nanos.padStart(9, "0")}`;
  }
  const dashed = DASH_RE.exec(payHash);
  if (!dashed) return "";
  return `${dashed[1]}-${dashed[2]}-${dashed[3].padStart(9, "0")}`;
}

/**
 * @param {any[] | undefined} transfers
 * @param {string} payer
 */
function paidPair(transfers, payer) {
  const rows = transfers ?? [];
  const sent = rows.some((row) => row.account === payer && Number(row.amount) <= -VAULT_PAY_TINYBARS);
  const got = rows.some((row) => row.account === VAULT_OPERATOR_ID && Number(row.amount) >= VAULT_PAY_TINYBARS);
  return sent && got;
}

/**
 * @param {unknown} value
 * @returns {Record<string, any> | null}
 */
function asRecord(value) {
  return value && typeof value === "object" ? value : null;
}

/**
 * @param {unknown} body
 * @returns {Record<string, any>[]}
 */
function txList(body) {
  const row = asRecord(body);
  const list = row && Array.isArray(row.transactions) ? row.transactions : [];
  return /** @type {Record<string, any>[]} */ (list.map((item) => asRecord(item)).filter(Boolean));
}

/**
 * @param {MirrorFn} mirror
 * @param {unknown} timestamp
 * @param {string} payer
 */
async function paymentAtTimestamp(mirror, timestamp, payer) {
  if (!timestamp) return null;
  const body = await mirror(`/transactions?timestamp=${encodeURIComponent(String(timestamp))}&limit=8`);
  return txList(body).find((tx) => tx.result === "SUCCESS" && paidPair(tx.transfers, payer)) ?? null;
}

/**
 * @param {MirrorFn} mirror
 * @param {string} payer
 * @param {number} windowSec
 * @param {number} nowSec
 * @param {number} notBefore
 */
async function scanAccount(mirror, payer, windowSec, nowSec, notBefore) {
  const body = await mirror(`/transactions?account.id=${encodeURIComponent(payer)}&limit=25&order=desc`);
  if (body && body.__error) return { network: true, hits: [] };
  const hits = [];
  for (const tx of txList(body)) {
    if (tx.result !== "SUCCESS") continue;
    if (tx.name !== "ETHEREUMTRANSACTION" && tx.name !== "CRYPTOTRANSFER") continue;
    if (!paidPair(tx.transfers, payer)) continue;
    const when = Number(String(tx.consensus_timestamp ?? "").split(".")[0] || 0);
    if (windowSec > 0 && nowSec > 0 && when > 0 && nowSec - when > windowSec) continue;
    if (notBefore > 0 && when > 0 && when < notBefore) continue;
    const payTx = hederaAtId(tx.transaction_id);
    if (!payTx) continue;
    hits.push({ payTx, when, name: String(tx.name) });
  }
  return { network: false, hits };
}

/**
 * @param {{
 *   payer: string,
 *   evm?: string,
 *   payHash: string,
 *   allowFallback?: boolean,
 *   windowSec?: number,
 *   notBefore?: number,
 *   nowSec?: number,
 *   mirror: (path: string) => Promise<any>,
 *   isUsed?: (ids: string[]) => Promise<string | { file: string, detail: string } | null>,
 * }} input
 * @returns {Promise<VaultPayment>}
 */
export async function findVaultPayment(input) {
  const payer = String(input.payer ?? "");
  const payHash = String(input.payHash ?? "").trim();
  const evm = String(input.evm ?? "").toLowerCase();
  const mirror = input.mirror;
  const isUsed = input.isUsed ?? (async () => null);
  const windowSec = Number(input.windowSec ?? 0);
  const notBefore = Number(input.notBefore ?? 0);
  const nowSec = Number(input.nowSec ?? Math.floor(Date.now() / 1000));
  const allowFallback = input.allowFallback === true;

  if (!/^0\.0\.[1-9]\d*$/.test(payer)) {
    return { ok: false, retry: false, detail: "Payer account id is missing." };
  }

  /**
   * @param {string[]} ids
   * @returns {Promise<{ ok: false, retry: boolean, detail: string, file?: string, claimedFile?: string } | null>}
   */
  const usedDetail = async (ids) => {
    /** @type {string | { file: string, detail: string } | null} */
    let file = null;
    try {
      file = await isUsed(ids.filter(Boolean));
    } catch (err) {
      if (err && /** @type {{ mirrorUnread?: boolean }} */ (err).mirrorUnread) {
        return { ok: false, retry: true, detail: "The mirror did not answer. Wait a few seconds and check again. Do not pay again." };
      }
      throw err;
    }
    if (!file) return null;
    // A claim by another package is not "stored": the page must not treat it as its own copy.
    if (typeof file === "object") return { ok: false, retry: false, detail: file.detail, claimedFile: file.file };
    return { ok: false, retry: false, detail: `That payment already stored file ${file}.`, file };
  };

  if (payHash === "account") {
    if (!allowFallback) {
      return { ok: false, retry: false, detail: "Paste the transaction hash, or confirm you want the recent 1 HBAR payment from this account." };
    }
    const scanned = await scanAccount(mirror, payer, windowSec > 0 ? windowSec : 48 * 3600, nowSec, notBefore);
    if (scanned.network) return { ok: false, retry: true, detail: "The mirror did not answer. Wait a few seconds and check again. Do not pay again." };
    for (const hit of scanned.hits) {
      const taken = await usedDetail([hit.payTx]);
      if (taken) continue;
      return { ok: true, payTx: hit.payTx, at: hit.when, via: "account" };
    }
    return {
      ok: false,
      retry: true,
      detail: `No unused 1 HBAR payment from ${payer} to ${VAULT_OPERATOR_ID} is on the mirror in this window. Paste the HashScan transaction id if you have it. Do not pay again until you have checked.`,
    };
  }

  if (!HASH_RE.test(payHash) && !AT_RE.test(payHash) && !DASH_RE.test(payHash)) {
    return { ok: false, retry: false, detail: "Send the wallet transaction hash, or a HashScan transaction id." };
  }

  if (HASH_RE.test(payHash)) {
    const row = asRecord(await mirror(`/contracts/results/${payHash}`));
    if (row && row.__error) {
      return { ok: false, retry: true, detail: "The mirror did not answer. Wait a few seconds and check again. Do not pay again." };
    }
    if (row && row.to) {
      if (row.error_message) return { ok: false, retry: false, detail: "The HBAR transfer failed." };
      if (String(row.to).toLowerCase() !== VAULT_OPERATOR_EVM) {
        return { ok: false, retry: false, detail: "That hash was not a 1 HBAR payment to the operator." };
      }
      if (Number(row.amount ?? 0) < VAULT_PAY_TINYBARS) {
        return { ok: false, retry: false, detail: "The transfer is under 1 HBAR." };
      }
      const hit = await paymentAtTimestamp(mirror, row.timestamp, payer);
      if (hit) {
        const payTx = hederaAtId(hit.transaction_id);
        const taken = await usedDetail([payHash, payTx]);
        if (taken) return taken;
        return { ok: true, payTx, at: Number(String(hit.consensus_timestamp ?? row.timestamp ?? "").split(".")[0] || 0), via: "hash" };
      }
      // Some relays put the user in `from`. The public testnet relay does not:
      // `from` is the relay account. Accept the user-from case only when the
      // timestamp row could not be read and the address still matches.
      if (evm && String(row.from ?? "").toLowerCase() === evm) {
        const taken = await usedDetail([payHash]);
        if (taken) return taken;
        return { ok: true, payTx: "", at: Number(String(row.timestamp ?? "").split(".")[0] || 0), via: "hash-from" };
      }
      return {
        ok: false,
        retry: false,
        detail: `That hash reached the operator, but it did not move 1 HBAR from ${payer}. The mirror sender is the relay, not your account, unless the transfer list names you.`,
      };
    }
    if (!allowFallback) {
      return { ok: false, retry: true, detail: "That hash is not on the mirror yet. This page will check again. Do not pay again." };
    }
    const scanned = await scanAccount(mirror, payer, windowSec > 0 ? windowSec : 1800, nowSec, notBefore);
    if (scanned.network) return { ok: false, retry: true, detail: "The mirror did not answer. Wait a few seconds and check again. Do not pay again." };
    for (const hit of scanned.hits) {
      const taken = await usedDetail([payHash, hit.payTx]);
      if (taken) continue;
      return { ok: true, payTx: hit.payTx, at: hit.when, via: "fallback" };
    }
    return { ok: false, retry: true, detail: "That hash is not on the mirror yet. Wait a few seconds and check again. Do not pay again." };
  }

  const path = mirrorTxPath(payHash);
  if (!path) return { ok: false, retry: false, detail: "That transaction id is not a Hedera id." };
  const body = await mirror(`/transactions/${path}`);
  if (body && body.__error) return { ok: false, retry: true, detail: "The mirror did not answer. Wait a few seconds and check again. Do not pay again." };
  const tx = txList(body).find((row) => row.result === "SUCCESS" && paidPair(row.transfers, payer));
  if (!tx) {
    return { ok: false, retry: true, detail: "That transaction is not on the mirror yet as a 1 HBAR payment from this account to the operator. Do not pay again." };
  }
  const payTx = hederaAtId(tx.transaction_id) || canonicalPayTx(payHash);
  const taken = await usedDetail([payHash, payTx]);
  if (taken) return taken;
  return { ok: true, payTx, at: Number(String(tx.consensus_timestamp ?? "").split(".")[0] || 0), via: "id" };
}
