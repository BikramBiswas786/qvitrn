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

export function freshestHash(txs, seenList) {
  const seen = seenList instanceof Set ? seenList : new Set((seenList || []).map(hashOf));
  const rows = [];
  (txs || []).forEach((row, index) => {
    const hash = hashOf(row?.hash);
    if (!/^[0-9a-f]{64}$/.test(hash) || seen.has(hash)) return;
    rows.push({ hash, block: Number(row?.block) || 0, index });
  });
  rows.sort((a, b) => (b.block - a.block) || (b.index - a.index));
  return rows[0]?.hash || "";
}

async function listedTxs(payer, listTxs) {
  const local = typeof listTxs === "function" ? await listTxs(payer) : { txs: [] };
  let remote = [];
  if (typeof fetch === "function") {
    try {
      const sent = await fetch(`/api/midnight/data-nft?op=txs&address=${encodeURIComponent(payer)}`, {
        headers: { accept: "application/json" },
      });
      if (sent.ok) {
        const body = await sent.json();
        if (Array.isArray(body?.txs)) remote = body.txs;
      }
    } catch {
      /* same-origin lookup is optional when this runs outside the page */
    }
  }
  return [...(local?.txs || []), ...remote];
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

function describe(cause, depth = 0) {
  if (cause == null) return `empty (${String(cause)})`;
  if (typeof cause === "string") return cause || "empty string";
  if (typeof cause !== "object") return String(cause);
  if (depth > 2) return "nested";
  const parts = [];
  const name = cause.name || cause.constructor?.name;
  if (name && name !== "Object") parts.push(name);
  for (const key of ["message", "detail", "reason", "code", "errorCode", "description", "_tag", "_id"]) {
    if (cause[key] != null && cause[key] !== "") parts.push(`${key}=${String(cause[key])}`);
  }
  if (cause.cause) parts.push(`cause(${describe(cause.cause, depth + 1)})`);
  try {
    for (const key of Object.getOwnPropertySymbols(cause)) {
      const value = cause[key];
      if (value && typeof value === "object") parts.push(`sym(${describe(value, depth + 1)})`);
    }
  } catch {
    /* symbols were not readable */
  }
  try {
    const raw = JSON.stringify(cause, Object.getOwnPropertyNames(cause).filter((key) => key !== "stack"));
    if (raw && raw !== "{}") parts.push(raw.slice(0, 400));
  } catch {
    /* the wallet error was not serializable */
  }
  return parts.join(" | ") || "empty object";
}

function readableFunds(funds) {
  const dust = /dust=(\d+)/.exec(funds);
  const night = /night=(\d+)/.exec(funds);
  const bits = [];
  if (night) bits.push(`${Number(night[1]) / 1_000_000} tNIGHT`);
  if (dust) bits.push(`${(Number(dust[1]) / 1e15).toFixed(1)} DUST`);
  return bits.join(" and ") || funds;
}

async function walletFunds(api) {
  const lines = [];
  try {
    if (typeof api.getDustBalance !== "function") lines.push("dust=no-method");
    else {
      const dust = await withTimeout(api.getDustBalance(), 8_000, "dust unread");
      const balance = dust && typeof dust === "object" ? dust.balance : undefined;
      const cap = dust && typeof dust === "object" ? dust.cap : undefined;
      lines.push(`dust=${balance == null ? "none" : String(balance)}`);
      lines.push(`cap=${cap == null ? "none" : String(cap)}`);
    }
  } catch (cause) {
    lines.push(`dust-error=${describe(cause)}`);
  }
  try {
    if (typeof api.getUnshieldedBalances !== "function") lines.push("night=no-method");
    else {
      const balances = await withTimeout(api.getUnshieldedBalances(), 8_000, "night unread");
      const night = balances && typeof balances === "object" ? balances[NATIVE] : undefined;
      lines.push(`night=${night == null ? "none" : String(night)}`);
    }
  } catch (cause) {
    lines.push(`night-error=${describe(cause)}`);
  }
  return lines.join(" ");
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
  const prior = await listedTxs(payer, listTxs);
  const seen = new Set(prior.map((row) => hashOf(row.hash)).filter((hash) => /^[0-9a-f]{64}$/.test(hash)));
  const funds = await walletFunds(api);
  onStatus(`Approve ${whole} tNIGHT in the wallet window. Measured ${funds}.`);
  const output = { kind: "unshielded", type: NATIVE, value: BigInt(whole) * STAR, recipient };
  let made;
  let lastCause;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      made = await withTimeout(
        api.makeTransfer([output], { payFees: true }),
        90_000,
        "Lace or 1AM did not return a transfer in 90 seconds. Open the wallet and approve it. If no window opened, reload and press the button again. Nothing was submitted.",
      );
      lastCause = undefined;
      break;
    } catch (cause) {
      lastCause = cause;
      if (attempt === 0 && !/Wallet\.Proving/.test(describe(cause))) {
        onStatus("The wallet refused the first build. Waiting four seconds, then trying once more. Nothing has been submitted.");
        await delay(4_000);
      } else {
        break;
      }
    }
  }
  if (!made) {
    const dustZero = /dust=0+(\b|$)/.test(funds) || /dust=none/.test(funds);
    const capZero = /cap=0+(\b|$)/.test(funds) || /cap=none/.test(funds);
    const nightZero = /night=0+(\b|$)/.test(funds) || /night=none/.test(funds);
    const readable = readableFunds(funds);
    const said = describe(lastCause);
    let measured;
    if (/Wallet\.Proving/.test(said)) {
      measured = `The wallet has ${readable}. The balance is not the failure. Lace is set to a custom proof server at http://localhost:6300, and nothing is running there. This page cannot change that Lace setting. In the Midnight settings you just opened, select Run in this app (WASM), press Save configuration, then press Seal again. Do not leave Custom selected. Nothing was submitted.`;
    } else if (nightZero) measured = "This wallet reported no tNIGHT.";
    else if (dustZero && capZero) measured = "This wallet holds tNIGHT but cap is 0. NIGHT is not registered for DUST generation. Open Lace or 1AM, press Generate DUST on the Midnight account, confirm, then wait a few minutes.";
    else if (dustZero) measured = "This wallet holds tNIGHT and a dust cap, but the spendable dust balance is still 0. Generation has not produced a fee yet. Wait a few minutes, then press again.";
    else measured = `The wallet has ${readable}. It still refused to build the transfer. This is not a zero-dust reading. A previous build, or the payment already on the chain, can lock that coin until Lace finishes syncing. In Lace, stay on PREV, wait until DUST stops refilling, or reset the Midnight account sync, then press again.`;
    return fail(`${measured} Wallet said: ${said} Nothing was submitted.`);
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
    return fail(`The wallet refused the submit. ${describe(cause)} Nothing was recorded.`);
  }
  onStatus("The wallet submitted the transfer. Waiting for the Preview indexer to publish the new hash.");
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const recent = await listedTxs(payer, listTxs);
    const fresh = freshestHash(recent, seen);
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
  let answered = false;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const recent = await listedTxs(payer, listTxs);
    if (recent.length > 0) answered = true;
    const fresh = freshestHash(recent, seen);
    if (fresh) return { payTx: fresh, detail: `Preview transaction ${fresh}.` };
    await delay(2_500);
  }
  return {
    payTx: "",
    detail: answered
      ? "The indexer answered. None of those hashes are newer than the payment already counted. Do not approve another payment."
      : "The Preview indexer did not answer this read. The payment is not cancelled. Press Find the receipt again. Do not approve another payment.",
  };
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

const PENDING_MINT = "qv-pending-mint-v1";

export function rememberPending(address, row) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(PENDING_MINT, JSON.stringify({ address, ...row, payTx: "" }));
  } catch {
    /* the tab still holds the pending mint */
  }
}

export function pendingFor(address) {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(PENDING_MINT);
    const row = raw ? JSON.parse(raw) : null;
    if (!row || row.address !== address || row.payTx) return null;
    if (!row.objectId || !row.sealed?.plaintextSha384 || !row.deskId) return null;
    return row;
  } catch {
    return null;
  }
}

export function clearPending() {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(PENDING_MINT);
  } catch {
    /* already gone */
  }
}

export function startReceiptTransfer(api, payer) {
  if (typeof api?.makeTransfer !== "function") {
    return Promise.reject(new Error("This wallet cannot pay. Reconnect Lace or 1AM."));
  }
  if (!String(payer || "").startsWith("mn_addr_preview")) {
    return Promise.reject(new Error("Connect again. The Preview address was not saved."));
  }
  return api.makeTransfer(
    [{ kind: "unshielded", type: NATIVE, tokenType: NATIVE, value: STAR, recipient: payer }],
    { payFees: true },
  );
}

export function startShieldedTransfer(api, recipient, tokenType) {
  if (typeof api?.makeTransfer !== "function") {
    return Promise.reject(new Error("This wallet cannot sign a shielded transfer. Reconnect Lace or 1AM."));
  }
  if (!String(recipient || "").startsWith("mn_shield-addr")) {
    return Promise.reject(new Error("Connect again. The shielded address was not saved, so Lace cannot open the approval."));
  }
  const type = tokenType || NATIVE;
  return api.makeTransfer(
    [{ kind: "shielded", type, tokenType: type, value: 1n, recipient }],
    { payFees: true },
  );
}

export function hashFromWallet(value) {
  if (typeof value === "string") {
    const hex = hashOf(value);
    return /^[0-9a-f]{64}$/.test(hex) ? hex : "";
  }
  if (!value || typeof value !== "object") return "";
  for (const key of ["txHash", "hash", "txId", "identifier", "id"]) {
    const hex = hashOf(value[key]);
    if (/^[0-9a-f]{64}$/.test(hex)) return hex;
  }
  return hashFromWallet(value.tx);
}

export async function finishShieldedTransfer(api, made) {
  const tx = typeof made === "string" ? made : made?.tx ?? made;
  if (tx == null || (typeof tx === "string" && tx.length < 2)) {
    return { ok: false, txHash: "", detail: "The wallet did not build the shielded transfer. Nothing was submitted." };
  }
  let submitted;
  try {
    submitted = await withTimeout(
      api.submitTransaction(tx),
      90_000,
      "The wallet built the transfer but did not submit it. Approve it in Lace or 1AM.",
    );
  } catch (cause) {
    return { ok: false, txHash: "", detail: describe(cause) };
  }
  const txHash = hashFromWallet(submitted) || hashFromWallet(made);
  if (txHash) return { ok: true, txHash, detail: `Shielded transaction ${txHash}.` };
  return { ok: true, txHash: "", detail: "The wallet accepted the transfer but did not return a hash. Press Find the receipt. Do not approve a second payment." };
}

export async function signShieldedDownload(api) {
  if (typeof api?.getShieldedAddresses !== "function" || typeof api?.makeTransfer !== "function" || typeof api?.submitTransaction !== "function") {
    return { ok: false, txHash: "", detail: "This wallet cannot sign a shielded transfer. Reconnect Lace or 1AM." };
  }
  let recipient = "";
  try {
    const addresses = await withTimeout(api.getShieldedAddresses(), 12_000, "The wallet did not return a shielded address.");
    recipient = String(addresses?.shieldedAddress || "");
  } catch (cause) {
    return { ok: false, txHash: "", detail: describe(cause) };
  }
  if (!recipient.startsWith("mn_shield-addr")) {
    return { ok: false, txHash: "", detail: "The wallet did not return a shielded address. Stay on Midnight Preview and sign again." };
  }
  let type = NATIVE;
  if (typeof api.getShieldedBalances === "function") {
    try {
      const balances = await withTimeout(api.getShieldedBalances(), 8_000, "shielded balance unread");
      const found = Object.entries(balances || {}).find(([, amount]) => {
        try {
          return BigInt(amount) > 0n;
        } catch {
          return false;
        }
      });
      if (found) type = found[0];
    } catch {
      /* a shielded balance is optional; the transfer still asks for a shielded output */
    }
  }
  const seen = new Set();
  if (typeof api.getTxHistory === "function") {
    try {
      const prior = await api.getTxHistory(0, 8);
      for (const row of prior || []) seen.add(hashOf(row?.txHash || row?.hash));
    } catch {
      /* history is only used to spot the new hash */
    }
  }
  let made;
  try {
    made = await withTimeout(
      startShieldedTransfer(api, recipient, type),
      90_000,
      "The wallet did not sign the shielded transfer in 90 seconds. Approve it in Lace or 1AM. If proving fails, set Proof generator to Run in this app (WASM).",
    );
  } catch (cause) {
    const said = describe(cause);
    const proving = /Wallet\.Proving/.test(said)
      ? " Lace could not prove it. In Midnight settings select Run in this app (WASM), save, and download again."
      : "";
    return { ok: false, txHash: "", detail: `${said}${proving}` };
  }
  const finished = await finishShieldedTransfer(api, made);
  if (!finished.ok || finished.txHash) return finished;
  if (typeof api.getTxHistory === "function") {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const rows = await api.getTxHistory(0, 8);
        const fresh = (rows || []).map((row) => hashOf(row?.txHash || row?.hash)).find((hash) => /^[0-9a-f]{64}$/.test(hash) && !seen.has(hash));
        if (fresh) return { ok: true, txHash: fresh, detail: `Shielded transaction ${fresh}. The public unshielded list does not show the output.` };
      } catch {
        /* Lace rejects getTxHistory with Method not implemented */
      }
      await delay(1_500);
    }
  }
  return finished;
}
