/**
 * Recent unshielded Preview transactions for one address.
 * Runs on the server so the browser does not need a direct indexer socket.
 */

const WS = "wss://indexer.preview.midnight.network/api/v4/graphql/ws";
const QUERY = `subscription ($address: UnshieldedAddress!) {
  unshieldedTransactions(address: $address) {
    __typename
    ... on UnshieldedTransaction {
      transaction { hash block { height } }
    }
    ... on UnshieldedTransactionsProgress { highestTransactionId }
  }
}`;

function once(address) {
  const clean = String(address || "").trim();
  if (!/^mn_addr_preview1[0-9a-z]+$/.test(clean) || clean.length > 120) {
    return Promise.resolve({ ok: false, txs: [], detail: "That is not a Preview address." });
  }
  if (typeof WebSocket !== "function") {
    return Promise.resolve({ ok: false, txs: [], detail: "This server cannot open the Preview indexer socket." });
  }
  return new Promise((resolve) => {
    const txs = [];
    const seen = new Set();
    let done = false;
    let quiet;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(quiet);
      try { socket.close(); } catch { /* closed */ }
      const ordered = txs.slice().sort((a, b) => (b.block || 0) - (a.block || 0));
      resolve({
        ok: txs.length > 0,
        txs: ordered.slice(0, 8),
        detail: txs.length ? `${txs.length} Preview transaction${txs.length === 1 ? "" : "s"}.` : "The Preview indexer did not list a transaction for this address.",
      });
    };
    const socket = new WebSocket(WS, "graphql-transport-ws");
    const timer = setTimeout(finish, 8_000);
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
        const hash = String(row.transaction?.hash || "").replace(/^0x/i, "").toLowerCase();
        if (/^[0-9a-f]{64}$/.test(hash) && !seen.has(hash)) {
          seen.add(hash);
          txs.push({ hash, block: Number(row.transaction?.block?.height) || 0 });
          clearTimeout(quiet);
          quiet = setTimeout(finish, 700);
        }
      }
    });
    socket.addEventListener("error", () => finish());
  });
}

export async function readRecentTxsServer(address) {
  let last = { ok: false, txs: [], detail: "The Preview indexer did not answer." };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    last = await once(address);
    if (last.ok && last.txs.length > 0) return last;
    if (last.detail === "That is not a Preview address.") return last;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  return last;
}
