// @ts-nocheck
/**
 * Public unshielded UTXOs for one Preview address.
 * The indexer has no balance query. This reads the unshieldedTransactions subscription.
 * No viewing key. No phrase.
 */

const WS = "wss://indexer.preview.midnight.network/api/v4/graphql/ws";
const NIGHT = 1_000_000n;
const QUERY = `subscription ($address: UnshieldedAddress!) {
  unshieldedTransactions(address: $address) {
    __typename
    ... on UnshieldedTransaction {
      transaction { hash block { height } }
      createdUtxos { value tokenType intentHash outputIndex registeredForDustGeneration }
      spentUtxos { value tokenType intentHash outputIndex }
    }
    ... on UnshieldedTransactionsProgress { highestTransactionId }
  }
}`;

function unspent(created, spent) {
  const dead = new Set(spent.map((row) => `${row.intentHash}:${row.outputIndex}`));
  return created.filter((row) => !dead.has(`${row.intentHash}:${row.outputIndex}`));
}

export function readUnshielded(address) {
  const clean = String(address || "").trim();
  if (!/^mn_addr_preview1[0-9a-z]+$/.test(clean) || clean.length > 120) {
    return Promise.resolve({ ok: false, detail: "That is not a Preview unshielded address. Nothing was read." });
  }
  return new Promise((resolve) => {
    let finished = false;
    const created = [];
    const spent = [];
    let highest = null;
    const finish = (result) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      try { socket.close(); } catch { /* already closed */ }
      resolve(result);
    };
    const socket = new WebSocket(WS, "graphql-transport-ws");
    const timer = window.setTimeout(() => finish({ ok: false, detail: "The Preview indexer did not list this address in time. Nothing was changed." }), 12_000);
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ type: "connection_init", payload: {} }));
    });
    socket.addEventListener("message", (event) => {
      let msg;
      try { msg = JSON.parse(String(event.data)); } catch { return; }
      if (msg.type === "connection_ack") {
        socket.send(JSON.stringify({ id: "1", type: "subscribe", payload: { query: QUERY, variables: { address: clean } } }));
        return;
      }
      if (msg.type === "error") {
        finish({ ok: false, detail: "The Preview indexer refused this address. Nothing was changed." });
        return;
      }
      const row = msg.payload?.data?.unshieldedTransactions;
      if (row?.__typename === "UnshieldedTransactionsProgress") highest = row.highestTransactionId;
      if (row?.__typename === "UnshieldedTransaction") {
        created.push(...(row.createdUtxos || []).map((utxo) => ({ ...utxo, hash: row.transaction?.hash, block: row.transaction?.block?.height })));
        spent.push(...(row.spentUtxos || []));
      }
      const seen = highest === 0 || (highest != null && created.length + spent.length > 0);
      if (!seen) return;
      const live = unspent(created, spent).filter((row) => row.tokenType === "0000000000000000000000000000000000000000000000000000000000000000");
      const raw = live.reduce((sum, row) => sum + BigInt(row.value || "0"), 0n);
      const whole = raw / NIGHT;
      const rest = raw % NIGHT;
      const registered = live.some((row) => row.registeredForDustGeneration === true);
      const tx = live.find((row) => row.hash)?.hash || created.find((row) => row.hash)?.hash || "";
      const night = rest === 0n ? `${whole.toString()} NIGHT` : `${raw.toString()} STAR`;
      finish({
        ok: true,
        address: clean,
        raw: raw.toString(),
        night,
        registeredForDust: registered,
        tx,
        block: live.find((row) => row.block)?.block,
        url: tx ? `https://preview.midnightexplorer.com/tx/${tx}` : "",
        detail: raw === 0n
          ? "Preview lists no unspent native tNIGHT on this address."
          : `${night} is listed (${raw.toString()} STAR). DUST registration is ${registered ? "on" : "off"}. Holding tNIGHT does not pay a fee.`,
      });
    });
    socket.addEventListener("error", () => finish({ ok: false, detail: "The Preview indexer could not be reached from this browser. Nothing was changed." }));
  });
}

/** Last few unshielded txs the Preview indexer lists for one address. */
export function readRecentTxs(address) {
  const clean = String(address || "").trim();
  if (!/^mn_addr_preview1[0-9a-z]+$/.test(clean) || clean.length > 120) {
    return Promise.resolve({ ok: false, txs: [], detail: "That is not a Preview address." });
  }
  return new Promise((resolve) => {
    const txs = [];
    const seen = new Set();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      try { socket.close(); } catch { /* closed */ }
      resolve({
        ok: true,
        txs: txs.slice(0, 8),
        detail: txs.length ? `${txs.length} recent Preview transaction${txs.length === 1 ? "" : "s"}.` : "The indexer listed no recent unshielded transactions for this address.",
      });
    };
    const socket = new WebSocket(WS, "graphql-transport-ws");
    const timer = window.setTimeout(finish, 6000);
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ type: "connection_init", payload: {} }));
    });
    socket.addEventListener("message", (event) => {
      let msg;
      try { msg = JSON.parse(String(event.data)); } catch { return; }
      if (msg.type === "connection_ack") {
        socket.send(JSON.stringify({ id: "1", type: "subscribe", payload: { query: QUERY, variables: { address: clean } } }));
        return;
      }
      if (msg.type === "error") {
        finish();
        return;
      }
      const row = msg.payload?.data?.unshieldedTransactions;
      if (row?.__typename === "UnshieldedTransaction") {
        const hash = String(row.transaction?.hash || "").replace(/^0x/i, "");
        if (hash && !seen.has(hash)) {
          seen.add(hash);
          txs.push({ hash, block: row.transaction?.block?.height ?? null });
        }
      }
      if (row?.__typename === "UnshieldedTransactionsProgress" && (row.highestTransactionId === 0 || txs.length > 0)) {
        window.setTimeout(finish, 400);
      }
    });
    socket.addEventListener("error", () => finish());
  });
}
