import { createDecipheriv, createHash } from "node:crypto";
import { dustCursorApplied, dustCursorCipher } from "../src/lib/midnight/dust-cursor.enc.ts";
import { handleMidnightAnchor, handleMidnightKeys } from "../src/lib/midnight/desk-http.mjs";
import { functionSql } from "./midnight-fn-db.mjs";

const INDEXER = "https://indexer.preview.midnight.network/api/v4/graphql";
const INDEXER_WS = "wss://indexer.preview.midnight.network/api/v4/graphql/ws";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function bundledCursor(seedHex) {
  if (!dustCursorCipher || dustCursorApplied < 1) return null;
  try {
    const key = createHash("sha256").update(`qvitrn-dust-cursor-v1\n${seedHex}`).digest();
    const packed = Buffer.from(dustCursorCipher, "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, packed.subarray(0, 12));
    decipher.setAuthTag(packed.subarray(12, 28));
    const snapshot = Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString("utf8");
    return snapshot.length > 20 ? snapshot : null;
  } catch {
    return null;
  }
}

async function indexed(idOrHash) {
  const bare = String(idOrHash).replace(/^0x/i, "").toLowerCase();
  if (!/^[0-9a-f]{32,128}$/.test(bare)) return null;
  const fields = bare.length === 64 ? ["hash", "identifier"] : ["identifier"];
  for (const field of fields) {
    const sent = await fetch(INDEXER, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: `{ transactions(offset: { ${field}: "${bare}" }) { hash block { height } } }` }),
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null);
    if (!sent?.ok) continue;
    const body = await sent.json().catch(() => null);
    const hit = body?.data?.transactions?.find((tx) => tx.hash);
    if (hit?.hash) return hit;
  }
  return null;
}

function rss() {
  const used = process.memoryUsage();
  return `rss=${Math.round(used.rss / 1e6)}MB heap=${Math.round(used.heapUsed / 1e6)}MB`;
}

function idleWallet(rx, label) {
  // Shielded and unshielded sync are not needed for a dust-paid contract deploy, and the unshielded
  // sync opens a Polkadot socket that does not fit beside the prover.
  const value = {
    protocolVersion: 2000000n,
    progress: {
      isConnected: true,
      isStrictlyComplete: () => true,
      isCompleteWithin: () => true,
      appliedIndex: 0n,
      highestRelevantWalletIndex: 0n,
    },
    balance: () => ({ total: 0n }),
    availableCoins: [],
  };
  const state = new rx.BehaviorSubject(value);
  const known = {
    state,
    start: async () => undefined,
    stop: async () => undefined,
    waitForSyncedState: async () => value,
    revertTransaction: async () => undefined,
    revertFailedSegments: async () => undefined,
    releaseRestoredPending: async () => undefined,
    balanceTransaction: async () => undefined,
    serializeState: async () => "",
  };
  return new Proxy(known, {
    get(target, prop, receiver) {
      // A function at `then` makes Promise.resolve wait forever. This stand-in is a wallet, not a promise.
      if (prop === "then") return undefined;
      if (Reflect.has(target, prop)) return Reflect.get(target, prop, receiver);
      if (typeof prop !== "string") return undefined;
      return (...args) => {
        console.log("SEAL idle", label, prop, args.length);
        return undefined;
      };
    },
  });
}

async function keyProvider() {
  if (!keyProvider.current) {
    const { WasmProver } = await import("@midnightntwrk/wallet-sdk-prover-client/effect");
    keyProvider.current = WasmProver.makeV9KeyMaterialProvider();
  }
  return keyProvider.current;
}

function keyMaterial() {
  return {
    lookupKey: async (keyLocation) => {
      console.log("SEAL lookupKey", keyLocation, rss());
      const found = await (await keyProvider()).lookupKey(keyLocation);
      const size = found?.proverKey?.byteLength ?? found?.proverKey?.length ?? 0;
      console.log("SEAL lookupKey done", keyLocation, size, rss());
      return found;
    },
    getParams: async (k) => {
      console.log("SEAL getParams", String(k), rss());
      const bytes = await (await keyProvider()).getParams(k);
      console.log("SEAL getParams done", String(k), bytes?.byteLength ?? bytes?.length ?? 0, rss());
      return bytes;
    },
  };
}

function compactUint(n) {
  if (n < 64) return Buffer.from([n << 2]);
  if (n < 16384) {
    const v = (n << 2) | 1;
    return Buffer.from([v & 0xff, (v >> 8) & 0xff]);
  }
  const v = (n << 2) | 2;
  const out = Buffer.alloc(4);
  out.writeUInt32LE(v >>> 0);
  return out;
}

// Unsigned midnight.sendMnTransaction. Call index 0x0500 on Preview, checked against the live runtime.
function midnightExtrinsic(txBytes) {
  const payload = Buffer.from(txBytes);
  const inner = Buffer.concat([Buffer.from([0x04, 0x05, 0x00]), compactUint(payload.length), payload]);
  return Buffer.concat([compactUint(inner.length), inner]);
}

async function rpcCall(hex) {
  const payload = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "author_submitExtrinsic", params: [hex] });
  const posted = await fetch("https://rpc.preview.midnight.network", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: payload,
    signal: AbortSignal.timeout(12_000),
  }).catch(() => null);
  if (posted?.ok) {
    const body = await posted.json().catch(() => null);
    if (body) return body;
  }
  // Preview's HTTP front rejects this function's address. The websocket is the same RPC and does accept it.
  const ws = new WebSocket("wss://rpc.preview.midnight.network");
  const text = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try { ws.close(); } catch { /* already closed */ }
      reject(new Error(`Midnight websocket submit timed out (HTTP ${posted?.status ?? "unreachable"}).`));
    }, 20_000);
    ws.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error(`Midnight websocket submit failed (HTTP ${posted?.status ?? "unreachable"}).`));
    });
    ws.addEventListener("open", () => ws.send(payload));
    ws.addEventListener("message", (event) => {
      clearTimeout(timer);
      resolve(typeof event.data === "string" ? event.data : Buffer.from(event.data).toString("utf8"));
      try { ws.close(); } catch { /* already closed */ }
    });
  });
  return JSON.parse(text);
}

async function httpSubmit(tx) {
  const serialized = typeof tx?.serialize === "function" ? tx.serialize() : null;
  if (!serialized) throw new Error("The finalized transaction had no bytes. Nothing was submitted.");
  const raw = typeof serialized === "string"
    ? Buffer.from(serialized.replace(/^0x/, ""), "hex")
    : serialized;
  const hex = `0x${midnightExtrinsic(raw).toString("hex")}`;
  const body = await rpcCall(hex);
  if (!body?.result) {
    const reason = body?.error?.data || body?.error?.message || "no result";
    throw new Error(`Midnight submit was refused: ${String(reason).slice(0, 240)}. Nothing was submitted.`);
  }
  return body.result;
}

async function proveInProcess(transaction) {
  console.log("SEAL prove", rss());
  const [{ prove, check }, ledger] = await Promise.all([
    import("@midnightntwrk/zkir-v2"),
    import("@midnightntwrk/ledger-v9"),
  ]);
  const km = keyMaterial();
  const provider = {
    lookupKey: (keyLocation) => km.lookupKey(keyLocation),
    getParams: (k) => km.getParams(k),
    check: (preimage) => check(preimage, km),
    prove: (preimage, keyLocation, overwrite) => {
      console.log("SEAL circuit", keyLocation, rss());
      return prove(preimage, km, overwrite);
    },
  };
  const unbound = await transaction.prove(provider, ledger.CostModel.initialCostModel());
  console.log("SEAL prove done", rss());
  return unbound;
}

async function openWallet(seedHex, dustSnapshot) {
  const sdk = await import("@midnightntwrk/wallet-sdk");
  const dustSdk = await import("@midnightntwrk/wallet-sdk-dust-wallet");
  const rx = await import("rxjs");
  const seeds = sdk.WalletSeeds.fromMasterSeed(Buffer.from(seedHex, "hex"));
  const keystore = sdk.createKeystore({ kind: "schnorr", secret: seeds.unshielded }, "preview");
  const publicKey = sdk.PublicKey.fromKeyStore(keystore);
  const history = new sdk.InMemoryTransactionHistoryStorage(sdk.WalletEntrySchema, sdk.mergeWalletEntries);
  const forcedVersion = new rx.BehaviorSubject(0n);
  const lift = (walletState, forced) => {
    const current = BigInt(walletState.protocolVersion);
    const next = BigInt(forced);
    if (next <= current) return walletState;
    return new Proxy(walletState, {
      get(target, prop) {
        if (prop === "protocolVersion") return next;
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  };
  // Preview is ledger 9. Answering here skips the indexer probe, which does not time out inside WalletFacade.init.
  const chainVersionProbe = async () => 2000000n;
  const trace = [];
  const mark = (label) => {
    trace.push(label);
    console.log("SEAL", label, rss());
  };
  const stuck = (ms) => sleep(ms).then(() => {
    throw new Error(`Midnight init timed out after ${trace.join(" > ") || "start"}. No transfer was submitted.`);
  });
  mark("open");
  const wallet = await Promise.race([
    sdk.WalletFacade.init({
      configuration: {
        networkId: "preview",
        costParameters: { feeBlocksMargin: 5, additionalFeeOverhead: 300_000_000_000_000n },
        indexerClientConnection: { indexerHttpUrl: INDEXER, indexerWsUrl: INDEXER_WS, keepAlive: 5_000 },
        txHistoryStorage: history,
        chainVersionProbe,
      },
      // HTTP submit, no relay socket. The Polkadot client does not fit beside this function.
      submissionService: async () => ({
        submitTransaction: httpSubmit,
        close: async () => undefined,
      }),
      // In-process dust/zswap proofs. The worker copies parameters a second time and that is what crossed the cap.
      provingService: async () => ({ prove: proveInProcess }),
      shielded: async () => {
        mark("shielded");
        return idleWallet(rx, "shielded");
      },
      unshielded: async (resolved) => {
        mark("unshielded");
        const opened = await Promise.race([
          sdk.UnshieldedWallet({ ...resolved, chainVersionProbe }).startWithPublicKey(publicKey),
          sleep(8_000).then(() => { throw new Error(`Midnight unshielded open timed out after ${trace.join(" > ")}. No transfer was submitted.`); }),
        ]);
        mark("unshielded-ready");
        const state = rx.combineLatest([opened.state, forcedVersion]).pipe(rx.map(([walletState, forced]) => lift(walletState, forced)));
        return new Proxy(opened, {
          get(target, prop, receiver) {
            if (prop === "state") return state;
            const value = Reflect.get(target, prop, receiver);
            return typeof value === "function" ? value.bind(target) : value;
          },
        });
      },
      dust: async (resolved) => {
        mark("dust");
        const built = dustSdk.DustWallet({ ...resolved, skipLedgerV8DustHistory: true, chainVersionProbe });
        mark("dust-built");
        if (!dustSnapshot) throw new Error("The dust cursor is not on this function. No transfer was submitted.");
        try {
          const restored = built.restore(dustSnapshot);
          mark("dust-restored");
          return restored;
        } catch (error) {
          console.error("SEAL dust cursor restore failed", error instanceof Error ? error.message : error);
          throw new Error("The dust cursor on this function did not open. No transfer was submitted.");
        }
      },
    }),
    stuck(25_000),
  ]);
  mark("init");
  await Promise.race([
    wallet.start(seeds),
    sleep(30_000).then(() => { throw new Error(`Midnight wallet start timed out after ${trace.join(" > ")}. No transfer was submitted.`); }),
  ]);
  mark("started");
  return { wallet, keystore, bump: (version) => forcedVersion.next(version) };
}

async function dustView(opened) {
  const rx = await import("rxjs");
  const snap = await Promise.race([
    rx.firstValueFrom(opened.wallet.dust.state),
    sleep(8_000).then(() => null),
  ]);
  if (!snap) return { applied: "0", target: "?", caught: false, dust: 0n, silent: true };
  if (snap?.protocolVersion != null) opened.bump(snap.protocolVersion > 2000000n ? snap.protocolVersion : 2000000n);
  const progress = snap?.progress || {};
  let dust = 0n;
  try {
    const reading = typeof snap.balance === "function" ? snap.balance(new Date()) : snap.balance;
    const total = reading && typeof reading === "object" ? reading.total : reading;
    if (typeof total === "bigint") dust = total;
  } catch { /* not readable yet */ }
  return {
    applied: progress.appliedIndex?.toString?.() ?? "0",
    target: progress.highestRelevantWalletIndex?.toString?.() ?? "?",
    caught: Boolean(progress.isConnected && progress.isCompleteWithin?.(2_000n)),
    dust,
  };
}

function deployTx(ledger, payload) {
  const bytes = new TextEncoder().encode(payload);
  const aligned = { value: [bytes], alignment: [{ tag: "atom", value: { tag: "bytes", length: bytes.length } }] };
  const state = new ledger.ContractState();
  state.data = new ledger.ChargedState(ledger.StateValue.newCell(aligned));
  const deploy = new ledger.ContractDeploy(state);
  const intent = ledger.Intent.new(new Date(Date.now() + 30 * 60 * 1000)).addDeploy(deploy);
  const tx = ledger.Transaction.fromParts("preview", undefined, undefined, intent);
  return { tx, deploy };
}

async function walletOf(seedHex) {
  if (!globalThis.__qvSealWallet) {
    globalThis.__qvSealWallet = openWallet(seedHex, bundledCursor(seedHex)).catch((error) => {
      globalThis.__qvSealWallet = undefined;
      throw error;
    });
  }
  return globalThis.__qvSealWallet;
}

function dropWallet() {
  globalThis.__qvSealWallet = undefined;
}

let sealQueue = Promise.resolve();
function enqueueSeal(work) {
  const run = sealQueue.then(work, work);
  sealQueue = run.then(() => undefined, () => undefined);
  return run;
}

function spentDust(error) {
  const text = error instanceof Error ? error.message : String(error);
  return /custom error:\s*196/i.test(text) || /DustDoubleSpend/i.test(text);
}

function liveDustTip() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket("wss://indexer.preview.midnight.network/api/v4/graphql/ws", ["graphql-transport-ws"]);
    const timer = setTimeout(() => {
      try { ws.close(); } catch { /* already closed */ }
      reject(new Error("Midnight dust tip timed out."));
    }, 15_000);
    ws.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("Midnight dust tip socket failed."));
    });
    ws.addEventListener("open", () => ws.send(JSON.stringify({ type: "connection_init", payload: {} })));
    ws.addEventListener("message", (event) => {
      let msg;
      try {
        msg = JSON.parse(typeof event.data === "string" ? event.data : Buffer.from(event.data).toString("utf8"));
      } catch {
        return;
      }
      if (msg.type === "connection_ack") {
        ws.send(JSON.stringify({
          id: "1",
          type: "subscribe",
          payload: { query: "subscription { dustLedgerEvents { id maxId } }" },
        }));
        return;
      }
      if (msg.type === "next") {
        clearTimeout(timer);
        try { ws.close(); } catch { /* already closed */ }
        const maxId = msg.payload?.data?.dustLedgerEvents?.maxId;
        if (maxId == null) reject(new Error("Midnight dust tip was empty."));
        else resolve(BigInt(maxId));
        return;
      }
      if (msg.type === "error" || msg.type === "connection_error") {
        clearTimeout(timer);
        try { ws.close(); } catch { /* already closed */ }
        reject(new Error("Midnight dust tip was refused."));
      }
    });
  });
}

async function waitForFreshDust(opened, budgetMs) {
  const start = Date.now();
  const deadline = start + budgetMs;
  let tip = 0n;
  let view = null;
  const tipJob = liveDustTip().then((value) => {
    tip = value;
    return value;
  }).catch((error) => {
    console.error("SEAL tip", error instanceof Error ? error.message : error);
    return 0n;
  });
  while (Date.now() < deadline) {
    if (tip === 0n) await Promise.race([tipJob, sleep(1_000)]);
    view = await dustView(opened);
    const applied = BigInt(view.applied || "0");
    console.log("SEAL dust", view.applied, view.target, String(tip), view.silent ? "silent" : String(view.dust > 0n), rss());
    // A restored cursor is complete only against the tip it was saved at. Custom error 196
    // is that cursor spending a coin a later event already spent. Wait until this process
    // has applied the indexer's current dust-event tip before selecting a coin.
    if (tip > 0n && applied + 1n >= tip && view.dust > 0n) return { ...view, tip: tip.toString() };
    await sleep(2_000);
  }
  return view ? { ...view, tip: tip > 0n ? tip.toString() : view.target } : view;
}

async function submitOnce(opened, payload, view) {
  const ledger = await import("@midnightntwrk/wallet-sdk/ledger/v9");
  const abstractions = await import("@midnightntwrk/wallet-sdk-abstractions");
  const built = deployTx(ledger, payload);
  const fork = abstractions.ProtocolVersion.V9NativeForkVersion;
  opened.bump(fork);
  await sleep(200);
  const seen = opened.wallet.currentVersion();
  const stamp = BigInt(seen) >= BigInt(fork) ? seen : fork;
  const handle = abstractions.WalletTransaction.adopt("Unproven", built.tx, stamp);
  const ttl = new Date(Date.now() + 30 * 60 * 1000);
  const recipe = await opened.wallet.balanceUnprovenTransaction(handle, { ttl, tokenKindsToBalance: ["dust"] });
  const signed = await opened.wallet.signRecipe(recipe, (data) => opened.keystore.signDataAsync(data));
  const finalized = await opened.wallet.finalizeRecipe(signed);
  const sent = await opened.wallet.submitTransaction(finalized);
  const bare = String(sent).replace(/^0x/i, "").toLowerCase();
  let hit = null;
  const indexedBy = Date.now() + 25_000;
  while (Date.now() < indexedBy) {
    hit = await indexed(bare);
    if (hit?.hash && /^[0-9a-f]{64}$/.test(String(hit.hash).replace(/^0x/i, ""))) break;
    hit = null;
    await sleep(3_000);
  }
  if (!hit?.hash) {
    return { ok: false, pending: true, applied: view.applied, target: view.target, detail: "Midnight accepted the seal but the indexer has not published its hash yet. Nothing else was submitted." };
  }
  const hash = String(hit.hash).replace(/^0x/i, "").toLowerCase();
  return {
    ok: true,
    tx: hash,
    url: `https://midnight-preview.subscan.io/extrinsic/0x${hash}`,
    applied: view.applied,
    target: view.target,
    detail: `Midnight Preview deployed contract ${String(built.deploy.address)} at block ${hit?.block?.height ?? "?"}. The seal JSON is the contract state inside the transaction.`,
  };
}

async function seal(payload) {
  const beats = setInterval(() => console.log("SEAL tick", rss()), 5_000);
  try {
  const seedHex = (process.env.MIDNIGHT_SEED_HEX ?? "").replace(/^0x/, "").trim();
  if (!/^[0-9a-f]{64}$/.test(seedHex)) throw new Error("Midnight seed is not set on the server. Nothing was submitted.");
  let lastSpent = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    if (attempt > 1) {
      // Reopening would restore the saved cursor and spend the same coin again. Keep this wallet
      // and let it apply the spend it just learned about.
      await sleep(8_000);
    }
    const opened = await walletOf(seedHex);
    const view = await waitForFreshDust(opened, attempt === 1 ? 170_000 : 60_000);
    const applied = BigInt(view?.applied || "0");
    const tip = BigInt(view?.tip || "0");
    if (!view || tip === 0n || applied + 1n < tip || view.dust <= 0n) {
      return { ok: false, applied: view?.applied, target: view?.tip || view?.target, detail: `Fee cursor ${view?.applied ?? "0"} of ${view?.tip || view?.target || "?"}. The dust wallet is still syncing, so nothing was submitted. Press the button again in a moment.` };
    }
    try {
      return await submitOnce(opened, payload, view);
    } catch (error) {
      if (attempt < 2 && spentDust(error)) {
        lastSpent = error;
        console.error("SEAL dust coin already spent, waiting for that event to apply");
        continue;
      }
      throw error;
    }
  }
  throw lastSpent ?? new Error("The dust fee coin was already spent. Nothing was submitted.");
  } finally {
    clearInterval(beats);
  }
}

/**
 * The Midnight desk, in its own function so the wallet does not share a process with the app.
 * It runs the same handlers as src/routes/api/rail.midnight.ts: desk origin, Midnight
 * session cookie, signed statement, nonce, quota. Only the submit step lives here.
 */
async function submit(payload) {
  try {
    const moved = await enqueueSeal(() => seal(payload));
    return { ok: Boolean(moved.ok), hash: moved.tx, detail: moved.detail, pending: !moved.ok && moved.applied != null };
  } catch (error) {
    console.error("SEAL", error);
    const bits = [error instanceof Error ? error.message : String(error)];
    const cause = error?.cause;
    if (cause) bits.push(typeof cause === "string" ? cause : (cause.message || String(cause)));
    return { ok: false, detail: bits.join(" | ").slice(0, 400) };
  }
}

export default {
  async fetch(request) {
    if (request.method === "GET") return handleMidnightKeys(request);
    return handleMidnightAnchor(request, { sql: functionSql, submit });
  },
};
