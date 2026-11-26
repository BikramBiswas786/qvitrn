import { createDecipheriv, createHash } from "node:crypto";
import "@midnightntwrk/zkir-v2";
import { dustCursorApplied, dustCursorCipher } from "@/lib/midnight/dust-cursor.enc";

/**
 * One native Preview self-transfer from the funded unshielded desk address.
 * A dust cursor (shipped encrypted, remembered in this process, or stored in the database)
 * skips the fee-tree replay. The cursor never goes to, or comes from, the browser.
 */

const INDEXER = "https://indexer.preview.midnight.network/api/v4/graphql";
const INDEXER_WS = "wss://indexer.preview.midnight.network/api/v4/graphql/ws";
const RPC_HTTP = "https://rpc.preview.midnight.network";

type DustSnap = {
  progress?: {
    isConnected?: boolean;
    appliedIndex?: bigint;
    highestRelevantWalletIndex?: bigint;
    isCompleteWithin?: (gap: bigint) => boolean;
  };
  balance?: (time: Date) => { total?: bigint } | bigint;
  protocolVersion?: unknown;
};

export type TransferResult = {
  ok: boolean;
  hash?: string;
  block?: number;
  address?: string;
  detail: string;
  pending?: boolean;
  applied?: string;
  target?: string;
};

type HeldCursor = { applied: number; snapshot: string };
const held = globalThis as typeof globalThis & { __qvitrnDust?: HeldCursor };

async function forgetCursor() {
  held.__qvitrnDust = undefined;
  if (!process.env.DATABASE_URL?.trim()) return;
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await sql`delete from midnight_dust_cursor where id = 'desk'`;
  } catch {
    /* a stuck cursor is worse than a missing row */
  }
}

async function watchDust(opened: { wallet: { dust: { state: unknown } }; bumpVersion: (version: unknown) => void }, ms: number) {
  const deadline = Date.now() + ms;
  let first = "";
  let applied = "0";
  let target = "?";
  let connected = false;
  let dust = 0n;
  while (Date.now() < deadline) {
    const snap = await dustSnapshotOf(opened.wallet);
    const progress = snap?.progress;
    if (snap?.protocolVersion != null) opened.bumpVersion(snap.protocolVersion);
    applied = progress?.appliedIndex?.toString() ?? applied;
    target = progress?.highestRelevantWalletIndex?.toString() ?? target;
    if (!first) first = applied;
    connected = Boolean(progress?.isConnected);
    dust = dustTotal(snap);
    const caught = Boolean(progress?.isConnected && progress.isCompleteWithin?.(2_000n));
    if (caught || dust > 0n) return { go: true, applied, target, connected, dust, moved: applied !== first };
    await sleep(2_000);
  }
  return { go: false, applied, target, connected, dust, moved: Boolean(first) && applied !== first };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function bundledCursor(seedHex: string): HeldCursor | null {
  if (!dustCursorCipher || dustCursorApplied < 1) return null;
  try {
    const key = createHash("sha256").update(`qvitrn-dust-cursor-v1\n${seedHex}`).digest();
    const packed = Buffer.from(dustCursorCipher, "base64");
    const iv = packed.subarray(0, 12);
    const tag = packed.subarray(12, 28);
    const data = packed.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const snapshot = Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    if (snapshot.length < 20) return null;
    return { applied: dustCursorApplied, snapshot };
  } catch {
    return null;
  }
}

function chooseCursor(candidates: Array<HeldCursor | null>): HeldCursor | null {
  let best: HeldCursor | null = null;
  for (const item of candidates) {
    if (!item) continue;
    if (!best || item.applied >= best.applied) best = item;
  }
  return best;
}

function remember(snapshot: string | undefined, applied: string) {
  if (!snapshot || snapshot.length < 20 || snapshot.length > 20_000_000) return;
  const next = Number(applied);
  const prev = held.__qvitrnDust?.applied ?? -1;
  if (!Number.isFinite(next) || next >= prev) {
    held.__qvitrnDust = { applied: Number.isFinite(next) ? next : Math.max(prev, 0), snapshot };
  }
}

async function dbCursor(): Promise<HeldCursor | null> {
  if (!process.env.DATABASE_URL?.trim()) return null;
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const rows = await sql<{ cursor: string; applied: number }>`select cursor, applied from midnight_dust_cursor where id = 'desk'`;
    const row = rows[0];
    if (!row?.cursor || row.cursor.length < 20) return null;
    return { applied: Number(row.applied || 0), snapshot: row.cursor };
  } catch {
    return null;
  }
}

async function saveDb(snapshot: string | undefined, applied: string): Promise<string> {
  if (!snapshot) return "no snapshot";
  if (snapshot.length > 20_000_000) return `snapshot too large (${snapshot.length})`;
  if (!process.env.DATABASE_URL?.trim()) return "no DATABASE_URL";
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const n = Number(applied);
    const appliedN = Number.isFinite(n) ? Math.trunc(n) : 0;
    await sql`insert into midnight_dust_cursor (id, cursor, applied) values ('desk', ${snapshot}, ${appliedN})
      on conflict (id) do update set cursor = excluded.cursor, applied = excluded.applied, updated_at = now()
      where midnight_dust_cursor.applied <= excluded.applied`;
    return "";
  } catch (cause) {
    return cause instanceof Error ? cause.message.slice(0, 180) : "cursor save failed";
  }
}

/** Keep the cursor on the server (process memory and database). Nothing is returned to the client. */
async function keepCursor(snapshot: string | undefined, applied: string) {
  remember(snapshot, applied);
  return saveDb(snapshot, applied);
}

export async function indexerBlock(): Promise<{ ok: boolean; height?: number; detail: string }> {
  let last = "no response";
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const sent = await fetch(INDEXER, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: "{ block { height } }" }),
        signal: AbortSignal.timeout(12_000),
      });
      const text = await sent.text();
      if (!sent.ok) {
        last = `HTTP ${sent.status}`;
        await sleep(1_200 * (attempt + 1));
        continue;
      }
      const body = JSON.parse(text) as { data?: { block?: { height?: number } } };
      const height = body.data?.block?.height;
      if (typeof height === "number") return { ok: true, height, detail: `Indexer block ${height}.` };
      last = "block height missing";
    } catch (error) {
      last = error instanceof Error ? error.message.slice(0, 80) : "request failed";
      await sleep(1_200 * (attempt + 1));
    }
  }
  return { ok: false, detail: `Midnight Preview indexer is not caught up (${last}). No transfer was submitted.` };
}

async function dustSnapshotOf(wallet: { dust: { state: unknown } }): Promise<DustSnap | null> {
  const rx = await import("rxjs");
  const state = wallet.dust.state;
  if (!state || typeof state !== "object") return null;
  return Promise.race([
    rx.firstValueFrom(state as import("rxjs").Observable<DustSnap>),
    sleep(8_000).then(() => null),
  ]);
}

async function openWallet(seedHex: string, dustSnapshot?: string, fresh = false) {
  if (typeof globalThis.WebSocket === "undefined") {
    throw new Error("This runtime has no WebSocket. No transfer was submitted.");
  }
  const sdk = await import("@midnightntwrk/wallet-sdk");
  const dustSdk = await import("@midnightntwrk/wallet-sdk-dust-wallet");
  const rx = await import("rxjs");
  const forcedVersion = new rx.BehaviorSubject<unknown>(0n);
  const seeds = sdk.WalletSeeds.fromMasterSeed(Buffer.from(seedHex, "hex"));
  const keystore = sdk.createKeystore({ kind: "schnorr", secret: seeds.unshielded }, "preview");
  const publicKey = sdk.PublicKey.fromKeyStore(keystore);
  const history = new sdk.InMemoryTransactionHistoryStorage(sdk.WalletEntrySchema, sdk.mergeWalletEntries);
  const config = {
    networkId: "preview" as const,
    costParameters: { feeBlocksMargin: 5, additionalFeeOverhead: 300_000_000_000_000n },
    relayURL: new URL("wss://rpc.preview.midnight.network"),
    indexerClientConnection: { indexerHttpUrl: INDEXER, indexerWsUrl: INDEXER_WS, keepAlive: 5_000 },
    txHistoryStorage: history,
    provers: { v9: { kind: "wasm" as const } },
  };
  const wallet = await sdk.WalletFacade.init({
    configuration: config,
    shielded: async (resolved: unknown) => {
      const opened = await sdk.ShieldedWallet(resolved as never).startWithSeed(seeds.shielded);
      const state = rx.combineLatest([opened.state, forcedVersion]).pipe(rx.map(([walletState, forced]) => {
        const current = BigInt(walletState.protocolVersion);
        const next = BigInt(forced as bigint);
        return next > current ? { ...walletState, protocolVersion: next } : walletState;
      }));
      return new Proxy(opened, {
        get(target, prop, receiver) {
          if (prop === "start") return async () => undefined;
          if (prop === "state") return state;
          const value = Reflect.get(target, prop, receiver);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    },
    unshielded: async (resolved: unknown) => {
      const opened = await sdk.UnshieldedWallet(resolved as never).startWithPublicKey(publicKey);
      const state = rx.combineLatest([opened.state, forcedVersion]).pipe(rx.map(([walletState, forced]) => {
        const current = BigInt((walletState as { protocolVersion: bigint }).protocolVersion);
        const next = BigInt(forced as bigint);
        if (next <= current) return walletState;
        return new Proxy(walletState as object, {
          get(target, prop, receiver) {
            if (prop === "protocolVersion") return next;
            const value = Reflect.get(target, prop, target);
            return typeof value === "function" ? value.bind(target) : value;
          },
        });
      }));
      return new Proxy(opened, {
        get(target, prop, receiver) {
          if (prop === "state") return state;
          const value = Reflect.get(target, prop, receiver);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    },
    dust: async (resolved) => {
      const base = { ...(resolved as object), skipLedgerV8DustHistory: true };
      const probes = typeof dustSdk.dustWalletProbes === "function" ? dustSdk.dustWalletProbes(base as never) : {};
      const built = dustSdk.DustWallet({ ...base, ...probes } as never);
      if (!fresh && dustSnapshot && dustSnapshot.length > 20) {
        try {
          return built.restore(dustSnapshot);
        } catch {
          /* bad cursor, start over */
        }
      }
      return built.startWithSeed(seeds.dust);
    },
  });
  await Promise.race([
    wallet.start(seeds),
    sleep(25_000).then(() => { throw new Error("Midnight wallet start timed out. No transfer was submitted."); }),
  ]);
  return {
    sdk,
    ledger: await import("@midnightntwrk/ledger-v9"),
    wallet,
    keystore,
    seeds,
    bumpVersion: (version: unknown) => forcedVersion.next(version),
  };
}

async function indexed(idOrHash: string): Promise<{ hash: string; block?: { height?: number } } | null> {
  const bare = idOrHash.replace(/^0x/i, "").toLowerCase();
  if (!/^[0-9a-f]{32,128}$/.test(bare)) return null;
  const fields = bare.length === 64 ? ["hash", "identifier"] : ["identifier"];
  for (const field of fields) {
    const sent = await fetch(INDEXER, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: `{ transactions(offset: { ${field}: "${bare}" }) { hash block { height } } }` }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!sent.ok) continue;
    const body = (await sent.json()) as { data?: { transactions?: { hash?: string; block?: { height?: number } }[] } };
    const hit = body.data?.transactions?.find((tx) => tx.hash);
    if (hit?.hash) return { hash: hit.hash, block: hit.block };
  }
  return null;
}

async function saveDust(wallet: { dust?: { serializeState?: () => Promise<string> } }): Promise<string | undefined> {
  try {
    const raw = await wallet.dust?.serializeState?.();
    if (typeof raw === "string" && raw.length > 20 && raw.length < 20_000_000) return raw;
  } catch {
    /* snapshot is optional */
  }
  return undefined;
}

async function deployEvidence(opened: { wallet: { currentVersion: () => unknown; balanceUnprovenTransaction: Function; signRecipe: Function; finalizeRecipe: Function; submitTransaction: Function }; keystore: { signDataAsync: (data: Uint8Array) => Promise<unknown> }; bumpVersion: (version: unknown) => void }, payload: string): Promise<TransferResult> {
  const ledger = await import("@midnightntwrk/wallet-sdk/ledger/v9");
  const abstractions = await import("@midnightntwrk/wallet-sdk-abstractions");
  const fork = abstractions.ProtocolVersion.V9NativeForkVersion;
  opened.bumpVersion(fork);
  const deadline = Date.now() + 8_000;
  let seen = opened.wallet.currentVersion();
  while (BigInt(seen as bigint) < BigInt(fork) && Date.now() < deadline) {
    opened.bumpVersion(fork);
    await sleep(200);
    seen = opened.wallet.currentVersion();
  }
  const stamp = BigInt(seen as bigint) >= BigInt(fork) ? seen : fork;
  const bytes = new TextEncoder().encode(payload);
  const aligned = { value: [bytes], alignment: [{ tag: "atom" as const, value: { tag: "bytes" as const, length: bytes.length } }] };
  const state = new ledger.ContractState();
  state.data = new ledger.ChargedState(ledger.StateValue.newCell(aligned));
  const deploy = new ledger.ContractDeploy(state);
  const intent = ledger.Intent.new(new Date(Date.now() + 30 * 60 * 1000)).addDeploy(deploy);
  const tx = ledger.Transaction.fromParts("preview", undefined, undefined, intent);
  const handle = abstractions.WalletTransaction.adopt("Unproven", tx, stamp as never);
  const recipe = await opened.wallet.balanceUnprovenTransaction(handle, { ttl: new Date(Date.now() + 30 * 60 * 1000), tokenKindsToBalance: ["dust"] });
  const signed = await opened.wallet.signRecipe(recipe, (data: Uint8Array) => opened.keystore.signDataAsync(data));
  const finalized = await opened.wallet.finalizeRecipe(signed);
  const sent = await opened.wallet.submitTransaction(finalized);
  const bare = String(sent).replace(/^0x/i, "").toLowerCase();
  const hit = await indexed(bare);
  const hash = (hit?.hash || bare).replace(/^0x/i, "");
  if (!/^[0-9a-f]{32,128}$/.test(hash)) return { ok: false, detail: "Midnight did not return a transaction id for the evidence deploy." };
  return {
    ok: true,
    hash,
    block: hit?.block?.height,
    address: String(deploy.address),
    detail: `Midnight Preview deployed contract ${String(deploy.address)} at block ${hit?.block?.height ?? "?"}. The seal JSON is the contract state inside the transaction. The desk paid in test tokens. The file is not in this state.`,
  };
}

function dustTotal(snap: DustSnap | null): bigint {
  try {
    const reading = snap?.balance?.(new Date());
    const total = typeof reading === "bigint" ? reading : reading?.total;
    return typeof total === "bigint" ? total : 0n;
  } catch {
    return 0n;
  }
}

/**
 * The only Midnight write this module exports: deploy one checked seal JSON as contract state.
 * The payload is built and checked by src/lib/midnight/desk-statement.mjs before it gets here.
 */
export async function previewDeploySeal(payload: string): Promise<TransferResult> {
  if (typeof payload !== "string" || payload.length < 3 || payload.length > 2048) {
    return { ok: false, detail: "The seal payload must be 3 to 2048 bytes. Nothing was submitted." };
  }
  return previewSelfTransfer(1n, payload);
}

/** Data-NFT cell only. Does not change the 2048-byte seal path. */
export async function previewDeployDataCell(payload: string): Promise<TransferResult> {
  if (typeof payload !== "string" || payload.length < 3 || payload.length > 28000) {
    return { ok: false, detail: "A data-NFT cell must be 3 to 28000 bytes. Nothing was submitted." };
  }
  return previewSelfTransfer(1n, payload);
}

/** One wallet session for every cell of one mint, so the dust catch-up is not repeated. */
export async function previewDeployDataSet(payloads: string[]): Promise<{ ok: boolean; detail: string; results: TransferResult[] }> {
  if (payloads.length < 1 || payloads.length > 9) return { ok: false, detail: "A dataset mint is 1 to 9 cells. Nothing was submitted.", results: [] };
  if (payloads.some((payload) => payload.length < 3 || payload.length > 28000)) {
    return { ok: false, detail: "A data-NFT cell must be 3 to 28000 bytes. Nothing was submitted.", results: [] };
  }
  const seedHex = (process.env.MIDNIGHT_SEED_HEX ?? "").replace(/^0x/, "").trim();
  if (!/^[0-9a-f]{64}$/.test(seedHex)) {
    return { ok: false, detail: "Midnight seed is not set on the server. Nothing was submitted. Not mainnet.", results: [] };
  }
  const cursor = chooseCursor([held.__qvitrnDust ?? null, bundledCursor(seedHex), await dbCursor()]);
  let opened: Awaited<ReturnType<typeof openWallet>> | null = null;
  try {
    opened = await openWallet(seedHex, cursor?.snapshot, false);
    let watch = await watchDust(opened, 15_000);
    if (!watch.go) {
      try { await opened.wallet.stop?.(); } catch { /* restart without the stuck cursor */ }
      opened = null;
      if (!watch.moved) await forgetCursor();
      opened = await openWallet(seedHex, undefined, true);
      watch = await watchDust(opened, 75_000);
    }
    if (!watch.go) {
      const next = await saveDust(opened.wallet);
      if (watch.moved && next) await keepCursor(next, watch.applied);
      return {
        ok: false,
        detail: `Fee wallet ${watch.applied} of ${watch.target}, indexer ${watch.connected ? "yes" : "no"}. ${watch.moved ? "It moved. Press mint again and it continues from here." : "It did not move, so the old cursor was dropped. Press mint once more."} No transfer yet. The file size is not the wait.`,
        results: [],
      };
    }
    const results: TransferResult[] = [];
    for (const payload of payloads) {
      const deployed = await Promise.race([
        deployEvidence(opened as never, payload),
        sleep(90_000).then(() => ({ ok: false as const, detail: "One cell did not return a receipt in 90 seconds. Nothing further was submitted." })),
      ]);
      results.push(deployed);
      if (!deployed.ok || !deployed.hash) {
        const next = await saveDust(opened.wallet);
        if (next) await keepCursor(next, watch.applied);
        return { ok: false, detail: deployed.detail || "Midnight refused a cell.", results };
      }
    }
    const next = await saveDust(opened.wallet);
    if (next) await keepCursor(next, watch.applied);
    return { ok: true, detail: "Every cell was submitted from one wallet session.", results };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 400) : "Midnight did not accept the dataset.";
    return { ok: false, detail: message, results: [] };
  } finally {
    try { await opened?.wallet.stop?.(); } catch { /* already closed */ }
  }
}

async function previewSelfTransfer(star: bigint, payload?: string): Promise<TransferResult> {
  if (star < 1n || star > 100n) return { ok: false, detail: "Midnight amount must be 1 to 100 raw units. Nothing was submitted." };
  const seedHex = (process.env.MIDNIGHT_SEED_HEX ?? "").replace(/^0x/, "").trim();
  if (!/^[0-9a-f]{64}$/.test(seedHex)) {
    return { ok: false, detail: "Midnight seed is not set on the server. Nothing was submitted. Not mainnet." };
  }
  const health = await indexerBlock();
  if (!health.ok) return { ok: false, detail: health.detail };

  const cursor = chooseCursor([held.__qvitrnDust ?? null, bundledCursor(seedHex), await dbCursor()]);
  let opened: Awaited<ReturnType<typeof openWallet>> | null = null;
  try {
    opened = await openWallet(seedHex, cursor?.snapshot);
    const writing = Boolean(payload && payload.length > 2);
    const budget = writing ? 90_000 : 25_000;
    const deadline = Date.now() + budget;
    let snap: DustSnap | null = null;
    while (Date.now() < deadline) {
      snap = await dustSnapshotOf(opened.wallet);
      const progress = snap?.progress;
      const version = snap?.protocolVersion;
      if (version != null) opened.bumpVersion(version);
      if (progress?.isConnected && progress.isCompleteWithin?.(2_000n)) break;
      if (dustTotal(snap) > 0n) break;
      await sleep(2_000);
    }
    const progress = snap?.progress;
    const applied = progress?.appliedIndex?.toString() ?? "0";
    const target = progress?.highestRelevantWalletIndex?.toString() ?? "?";
    const treesReady = Boolean(progress?.isConnected && progress.isCompleteWithin?.(2_000n));
    const dust = dustTotal(snap);
    const payable = treesReady || dust > 0n;
    if (!payable) {
      const next = await saveDust(opened.wallet);
      const saved = next ? await keepCursor(next, applied) : "no snapshot";
      return {
        ok: false,
        detail: `Fee wallet ${applied} of ${target}, dust none. ${saved ? `Cursor: ${saved}. ` : ""}No transfer yet. The file size is not the wait.`,
        pending: true,
        applied,
        target,
      };
    }

    if (payload && payload.length > 2) {
      const deployed = await Promise.race([
        deployEvidence(opened as never, payload),
        sleep(180_000).then(() => ({ ok: false as const, detail: "The deploy did not return a receipt in 180 seconds. Check this request before another seal." })),
      ]);
      const next = await saveDust(opened.wallet);
      await keepCursor(next, applied);
      return { ...deployed, applied, target };
    }

    const addresses = await import("@midnightntwrk/wallet-sdk-address-format");
    // Re-parse the keystore's own bech32m string with the address module imported here. The bundled
    // wallet SDK can carry its own copy of the address classes, and decoding across copies fails.
    let receiverAddress;
    let addressError = "";
    try {
      const bech = opened.keystore.getBech32Address();
      const text = typeof bech === "string" ? bech : String((bech as { asString?: () => string }).asString?.() ?? bech);
      if (!text.startsWith("mn_addr_preview")) throw new Error("not a Preview unshielded address");
      receiverAddress = addresses.MidnightBech32m.parse(text).decode(addresses.UnshieldedAddress, "preview");
    } catch (error) {
      addressError = error instanceof Error ? error.message.slice(0, 120) : "unknown";
    }
    if (!receiverAddress) throw new Error(`The desk keystore did not give an unshielded Preview address (${addressError || "empty"}). Nothing was submitted.`);

    const coinsReady = await (async () => {
      const rx = await import("rxjs");
      const coinDeadline = Date.now() + 12_000;
      while (Date.now() < coinDeadline) {
        const state = await rx.firstValueFrom(opened!.wallet.unshielded.state) as unknown as { availableCoins?: unknown[] | (() => unknown[]) };
        const coins = typeof state?.availableCoins === "function" ? state.availableCoins() : state?.availableCoins;
        if (Array.isArray(coins) && coins.length > 0) return true;
        await sleep(1_000);
      }
      return false;
    })();
    if (!coinsReady) {
      const next = await saveDust(opened.wallet);
      await keepCursor(next, applied);
      return {
        ok: false,
        detail: `Dust can pay, but no tNIGHT coin is visible yet on ${opened.keystore.getBech32Address().asString()}. Nothing was submitted.`,
        applied,
        target,
      };
    }

    const recipe = await Promise.race([
      opened.wallet.transferTransaction(
        [{ type: "unshielded", outputs: [{ amount: star, receiverAddress, type: opened.ledger.nativeToken().raw }] }],
        { ttl: new Date(Date.now() + 30 * 60 * 1000), payFees: true },
      ),
      sleep(90_000).then(() => { throw new Error("Building the Midnight transfer timed out. No transfer was submitted."); }),
    ]);
    const signed = await opened.wallet.signRecipe(recipe, (data: Uint8Array) => opened!.keystore.signDataAsync(data));
    const finalized = await opened.wallet.finalizeRecipe(signed);
    const hashed = (finalized as { transactionHash?: () => { toString(): string } }).transactionHash?.();
    const expected = hashed ? String(hashed).replace(/^0x/i, "").toLowerCase() : "";
    let submitted = /^[0-9a-f]{64}$/.test(expected) ? expected : "";
    try {
      const sent = await Promise.race([
        opened.wallet.submitTransaction(finalized),
        sleep(25_000).then(() => { throw new Error("Midnight submit timed out."); }),
      ]);
      const ident = String(sent).replace(/^0x/i, "").toLowerCase();
      if (/^[0-9a-f]{32,128}$/.test(ident)) submitted = ident;
    } catch {
      const raw = typeof (finalized as { serialize?: () => Uint8Array }).serialize === "function" ? (finalized as { serialize: () => Uint8Array }).serialize() : null;
      const hex = raw ? "0x" + Buffer.from(raw).toString("hex") : "";
      if (!hex) throw new Error("Midnight built the transfer, but the node did not take it.");
      const http = await fetch(RPC_HTTP, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "author_submitExtrinsic", params: [hex] }),
      });
      const body = (await http.json()) as { result?: string; error?: { message?: string } };
      if (!body.result) throw new Error(body.error?.message || "Midnight HTTP submit was refused.");
      if (!submitted) submitted = body.result.replace(/^0x/i, "").toLowerCase();
    }
    const bare = (expected || submitted).replace(/^0x/i, "").toLowerCase();
    let hit: { hash: string; block?: { height?: number } } | null = null;
    for (let i = 0; i < 2 && !hit; i += 1) {
      hit = await indexed(bare);
      if (!hit && submitted && submitted !== bare) hit = await indexed(submitted);
      if (!hit) await sleep(2_000);
    }
    const next = await saveDust(opened.wallet);
    const hash = (hit?.hash || (/^[0-9a-f]{64}$/.test(bare) ? bare : submitted)).replace(/^0x/i, "");
    if (!/^[0-9a-f]{32,128}$/.test(hash)) {
      await keepCursor(next, applied);
      return { ok: false, detail: "Midnight did not return a transaction id.", applied, target };
    }
    await keepCursor(next, applied);
    return {
      ok: true,
      hash,
      block: hit?.block?.height,
      applied,
      target,
      detail: hit
        ? `Midnight Preview indexed a ${star.toString()} raw-unit tNIGHT self-transfer at block ${hit.block?.height ?? "?"}.`
        : `Midnight accepted ${hash}. The indexer has not listed it yet.`,
    };
  } catch (error) {
    const next = opened ? await saveDust(opened.wallet) : undefined;
    const message = error instanceof Error ? error.message.slice(0, 400) : "Midnight did not accept the transfer.";
    await keepCursor(next, "0");
    return { ok: false, detail: message };
  } finally {
    try {
      await opened?.wallet.stop?.();
    } catch {
      /* already closed */
    }
  }
}
