/**
 * Pay tNIGHT from the connected Lace or 1AM wallet.
 * DesiredOutput.kind is only "unshielded" or "shielded" (connector API 4).
 * submitTransaction returns void. The receipt is a new indexer hash.
 */

const NATIVE = "0000000000000000000000000000000000000000000000000000000000000000";
const STAR = 1_000_000n;

function fail(detail, extra = {}) {
  return { ok: false, submitted: false, payTx: "", detail, ...extra };
}

function hashOf(value) {
  return String(value || "").replace(/^0x/i, "").trim().toLowerCase();
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout(work, ms, detail) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(detail)), ms);
    Promise.resolve(work).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function textOf(cause, fallback) {
  if (cause instanceof Error && cause.message) return cause.message;
  if (typeof cause === "string" && cause) return cause;
  if (cause && typeof cause === "object") {
    const msg = cause.message || cause.detail || cause.reason || cause.code;
    if (typeof msg === "string" && msg) return msg;
  }
  return fallback;
}

export async function payFromWallet(api, options) {
  const whole = Number(options.whole);
  const payer = String(options.payer || "");
  const recipient = String(options.recipient || "");
  const listTxs = options.listTxs;
  const onStatus = typeof options.onStatus === "function" ? options.onStatus : () => {};
  if (!Number.isInteger(whole) || whole < 1 || whole > 3) return fail("The payment is 1, 2, or 3 tNIGHT. Nothing was submitted.");
  if (!payer.startsWith("mn_addr_preview") || !recipient.startsWith("mn_addr_preview")) {
    return fail("The payment needs two Preview addresses. Nothing was submitted.");
  }
  if (typeof api?.makeTransfer !== "function" || typeof api?.submitTransaction !== "function" || typeof listTxs !== "function") {
    return fail("This wallet cannot pay. Update Lace or 1AM, then connect again. Nothing was submitted.");
  }
  const prior = await listTxs(payer);
  const seen = new Set((prior?.txs || []).map((row) => hashOf(row.hash)).filter((hash) => /^[0-9a-f]{64}$/.test(hash)));
  onStatus(`Approve ${whole} tNIGHT in the wallet window. That is ${whole},000,000 STAR. The desk fee cursor is not used.`);
  let made;
  try {
    made = await withTimeout(
      api.makeTransfer([{ kind: "unshielded", type: NATIVE, value: BigInt(whole) * STAR, recipient }], { payFees: true }),
      90_000,
      "Lace or 1AM did not return a transfer in 90 seconds. Open the wallet and approve it. If no window opened, reload and press the button again. Nothing was submitted.",
    );
  } catch (cause) {
    const why = textOf(cause, "The wallet did not build the transfer.");
    return fail(`${why} Common causes: the wallet has no tNIGHT, DUST is zero, or 1AM cannot reach Preview (NETWORK UNAVAILABLE). Fund tNIGHT at the faucet, generate DUST in the wallet, stay on PREV, then press again. Nothing was submitted.`);
  }
  const tx = typeof made === "string" ? made : made?.tx;
  if (typeof tx !== "string" || tx.length < 2) return fail("The wallet did not build a transfer. Nothing was submitted.");
  onStatus("The wallet built the transfer. Confirm it in Lace or 1AM if it is still waiting.");
  try {
    await withTimeout(
      api.submitTransaction(tx),
      90_000,
      "The wallet built the transfer but did not submit it within 90 seconds. Approve it in the wallet. Nothing was recorded.",
    );
  } catch (cause) {
    return fail(`${textOf(cause, "The wallet refused the transfer.")} Nothing was recorded.`);
  }
  onStatus("The wallet submitted the transfer. Waiting for the Preview indexer to publish the new hash.");
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const recent = await listTxs(payer);
    const fresh = (recent?.txs || []).map((row) => hashOf(row.hash)).find((hash) => /^[0-9a-f]{64}$/.test(hash) && !seen.has(hash));
    if (fresh) return { ok: true, submitted: true, payTx: fresh, detail: `Preview transaction ${fresh}.` };
    await delay(2_500);
  }
  return {
    ok: false,
    submitted: true,
    payTx: "",
    seen: [...seen],
    detail: "The wallet submitted the transfer. The Preview indexer has not listed a new hash yet. Do not approve a second payment. Press Find the receipt.",
  };
}

export async function findFreshReceipt(payer, seenList, listTxs) {
  const seen = new Set((seenList || []).map(hashOf));
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const recent = await listTxs(payer);
    const fresh = (recent?.txs || []).map((row) => hashOf(row.hash)).find((hash) => /^[0-9a-f]{64}$/.test(hash) && !seen.has(hash));
    if (fresh) return fresh;
    await delay(2_500);
  }
  return "";
}

const LOCAL_HOLDS = "qv-local-holds-v1";

export function rememberHold(address, row) {
  if (typeof localStorage === "undefined") return;
  try {
    const raw = localStorage.getItem(LOCAL_HOLDS);
    const map = raw ? JSON.parse(raw) : {};
    const list = Array.isArray(map[address]) ? map[address] : [];
    const next = list.filter((item) => item?.objectId !== row.objectId);
    next.unshift(row);
    map[address] = next.slice(0, 20);
    localStorage.setItem(LOCAL_HOLDS, JSON.stringify(map));
  } catch {
    /* the device blocked storage; the server row is the other copy */
  }
}

export function holdsFor(address) {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(LOCAL_HOLDS);
    const map = raw ? JSON.parse(raw) : {};
    return Array.isArray(map[address]) ? map[address] : [];
  } catch {
    return [];
  }
}
