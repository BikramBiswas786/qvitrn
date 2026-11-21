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
  const wallet = await sdk.WalletFacade.init({
    configuration: {
      networkId: "preview",
      costParameters: { feeBlocksMargin: 5, additionalFeeOverhead: 300_000_000_000_000n },
      relayURL: new URL("wss://rpc.preview.midnight.network"),
      indexerClientConnection: { indexerHttpUrl: INDEXER, indexerWsUrl: INDEXER_WS, keepAlive: 5_000 },
      txHistoryStorage: history,
      provers: { v9: { kind: "wasm" } },
    },
    shielded: async (resolved) => {
      const opened = await sdk.ShieldedWallet(resolved).startWithSeed(seeds.shielded);
      const state = rx.combineLatest([opened.state, forcedVersion]).pipe(rx.map(([walletState, forced]) => lift(walletState, forced)));
      return new Proxy(opened, {
        get(target, prop, receiver) {
          if (prop === "start") return async () => undefined;
          if (prop === "state") return state;
          const value = Reflect.get(target, prop, receiver);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    },
    unshielded: async (resolved) => {
      const opened = await sdk.UnshieldedWallet(resolved).startWithPublicKey(publicKey);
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
      const built = dustSdk.DustWallet({ ...resolved, skipLedgerV8DustHistory: true });
      if (dustSnapshot) {
        try { return built.restore(dustSnapshot); } catch { /* cold start */ }
      }
      return built.startWithSeed(seeds.dust);
    },
  });
  await Promise.race([
    wallet.start(seeds),
    sleep(25_000).then(() => { throw new Error("Midnight wallet start timed out. No transfer was submitted."); }),
  ]);
  return { wallet, keystore, bump: (version) => forcedVersion.next(version) };
}

async function dustView(opened) {
  const rx = await import("rxjs");
  const snap = await rx.firstValueFrom(opened.wallet.dust.state);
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

async function seal(payload) {
  const seedHex = (process.env.MIDNIGHT_SEED_HEX ?? "").replace(/^0x/, "").trim();
  if (!/^[0-9a-f]{64}$/.test(seedHex)) throw new Error("Midnight seed is not set on the server. Nothing was submitted.");
  const opened = await walletOf(seedHex);
  const deadline = Date.now() + 90_000;
  let view = null;
  while (Date.now() < deadline) {
    view = await dustView(opened);
    if (view.caught || view.dust > 0n) break;
    await sleep(2_000);
  }
  if (!view || (view.dust <= 0n && !view.caught)) {
    return { ok: false, applied: view?.applied, target: view?.target, detail: `Fee cursor ${view?.applied ?? "0"} of ${view?.target ?? "?"}. No transfer was submitted.` };
  }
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
  const hit = await indexed(bare);
  const hash = String(hit?.hash || bare).replace(/^0x/i, "");
  if (!/^[0-9a-f]{32,128}$/.test(hash)) return { ok: false, detail: "Midnight did not return a transaction id." };
  return {
    ok: true,
    tx: hash,
    url: `https://midnight-preview.subscan.io/extrinsic/0x${hash}`,
    applied: view.applied,
    target: view.target,
    detail: `Midnight Preview deployed contract ${String(built.deploy.address)} at block ${hit?.block?.height ?? "?"}. The seal JSON is the contract state inside the transaction.`,
  };
}

/**
 * The Midnight desk, in its own function so the wallet does not share a process with the app.
 * It runs the same handlers as src/routes/api/rail.midnight.ts: desk origin, Midnight
 * session cookie, signed statement, nonce, quota. Only the submit step lives here.
 */
async function submit(payload) {
  try {
    const moved = await seal(payload);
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
