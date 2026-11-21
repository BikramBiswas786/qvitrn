/**
 * One native Preview self-transfer.
 * Dust uses the ledger-v9 projections sync (collapsed trees), not a replay of every fee event.
 * A projections snapshot resumes the cursor on the next call.
 */

const INDEXER = "https://indexer.preview.midnight.network/api/v4/graphql";
const INDEXER_WS = "wss://indexer.preview.midnight.network/api/v4/graphql/ws";
const RPC_HTTP = "https://rpc.preview.midnight.network";
const FUNDED = "mn_addr_preview13grkh40pnfs2ngm8592p8t32kfra94rk64p5ph5ar7wewf03x2kqp8tmxz";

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
  detail: string;
  dustSnapshot?: string;
  applied?: string;
  target?: string;
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
  return rx.firstValueFrom(state as import("rxjs").Observable<DustSnap>);
}

async function openWallet(seedHex: string, dustSnapshot?: string) {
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
    unshielded: async (resolved: unknown) => sdk.UnshieldedWallet(resolved as never).startWithPublicKey(publicKey),
    dust: async (resolved) => {
      const v1 = await import("@midnightntwrk/wallet-sdk-dust-wallet/v1");
      const v2 = await import("@midnightntwrk/wallet-sdk-dust-wallet/v2");
      const configuration = { ...(resolved as object), skipLedgerV8DustHistory: true };
      const probed = { ...configuration, ...dustSdk.dustWalletProbes(configuration) };
      const parts = dustSdk.dustVariantConfigurations(probed);
      const Wallet = dustSdk.CustomForkingDustWallet(
        probed,
        { builder: new v1.V1Builder().withDefaults(), configuration: parts.v1 },
        {
          builder: new v2.V2Builder()
            .withDefaults()
            .withSync(v2.SyncService.makeEventLessSyncService, v2.SyncService.makeEventLessSyncCapability)
            .withStartAuxDefaults()
            .withMigration(parts.migration),
          configuration: parts.v2,
        },
      );
      // Event replay snapshots cannot resume a projections wallet. Only a projections cursor is restored.
      let cursor = dustSnapshot;
      if (cursor) {
        try {
          const parsed = JSON.parse(cursor) as { syncKind?: string };
          if (parsed.syncKind !== "projections") cursor = undefined;
        } catch {
          cursor = undefined;
        }
      }
      if (cursor && cursor.length > 20) {
        try {
          return Wallet.restore(cursor);
        } catch {
          /* bad cursor, start over */
        }
      }
      return Wallet.startWithSeed(seeds.dust);
    },
  });
  await wallet.start(seeds);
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
    if (typeof raw === "string" && raw.length > 20 && raw.length < 4_500_000) return raw;
  } catch {
    /* snapshot is optional */
  }
  return undefined;
}

export async function previewSelfTransfer(star: bigint, dustSnapshot?: string): Promise<TransferResult> {
  if (star < 1n || star > 100n) return { ok: false, detail: "Midnight amount must be 1 to 100 raw units. Nothing was submitted." };
  const seedHex = (process.env.MIDNIGHT_SEED_HEX ?? "").replace(/^0x/, "").trim();
  if (!/^[0-9a-f]{64}$/.test(seedHex)) {
    return { ok: false, detail: "Midnight seed is not set on the server. Nothing was submitted. Not mainnet." };
  }
  const health = await indexerBlock();
  if (!health.ok) return { ok: false, detail: health.detail };

  let opened: Awaited<ReturnType<typeof openWallet>> | null = null;
  try {
    opened = await openWallet(seedHex, dustSnapshot);
    const deadline = Date.now() + 240_000;
    let snap: DustSnap | null = null;
    while (Date.now() < deadline) {
      snap = await dustSnapshotOf(opened.wallet);
      const progress = snap?.progress;
      const version = snap?.protocolVersion;
      if (version != null) opened.bumpVersion(version);
      if (progress?.isConnected && progress.isCompleteWithin?.(2_000n)) break;
      await sleep(2_000);
    }
    const progress = snap?.progress;
    const applied = progress?.appliedIndex?.toString() ?? "0";
    const target = progress?.highestRelevantWalletIndex?.toString() ?? "?";
    const caughtUp = Boolean(progress?.isConnected && progress.isCompleteWithin?.(2_000n));
    if (!caughtUp) {
      const next = await saveDust(opened.wallet);
      return {
        ok: false,
        detail: `Fee sync ${applied} of ${target}. Continuing from this cursor. No transfer yet.`,
        dustSnapshot: next,
        applied,
        target,
      };
    }

    const addresses = await import("@midnightntwrk/wallet-sdk-address-format");
    let receiverAddress;
    try {
      const bech = opened.keystore.getBech32Address();
      if (bech && typeof bech.decode === "function") {
        receiverAddress = bech.decode(addresses.UnshieldedAddress, "preview");
      }
    } catch { /* fall through */ }
    if (!receiverAddress) {
      const parsed = addresses.MidnightBech32m.parse(FUNDED);
      receiverAddress = parsed.decode(addresses.UnshieldedAddress, "preview");
    }
    if (!receiverAddress) throw new Error("Could not build a valid UnshieldedAddress for the funded wallet.");

    const recipe = await opened.wallet.transferTransaction(
      [{ type: "unshielded", outputs: [{ amount: star, receiverAddress, type: opened.ledger.nativeToken().raw }] }],
      { ttl: new Date(Date.now() + 30 * 60 * 1000), payFees: true },
    );
    const signed = await opened.wallet.signRecipe(recipe, (data: Uint8Array) => opened!.keystore.signDataAsync(data));
    const finalized = await opened.wallet.finalizeRecipe(signed);
    const hashed = (finalized as { transactionHash?: () => { toString(): string } }).transactionHash?.();
    const expected = hashed ? String(hashed).replace(/^0x/i, "").toLowerCase() : "";
    let submitted = /^[0-9a-f]{64}$/.test(expected) ? expected : "";
    try {
      const sent = await opened.wallet.submitTransaction(finalized);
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
    for (let i = 0; i < 3 && !hit; i += 1) {
      hit = await indexed(bare);
      if (!hit && submitted && submitted !== bare) hit = await indexed(submitted);
      if (!hit) await sleep(3_000);
    }
    const next = await saveDust(opened.wallet);
    const hash = hit?.hash?.replace(/^0x/i, "") || bare;
    if (!/^[0-9a-f]{32,128}$/.test(hash)) {
      return { ok: false, detail: "Midnight did not return a transaction id.", dustSnapshot: next, applied, target };
    }
    return {
      ok: true,
      hash,
      block: hit?.block?.height,
      dustSnapshot: next,
      applied,
      target,
      detail: hit
        ? `Midnight Preview indexed a ${star.toString()} raw-unit tNIGHT self-transfer at block ${hit.block?.height ?? "?"}.`
        : `Midnight accepted ${hash}. The indexer has not listed it yet.`,
    };
  } catch (error) {
    const next = opened ? await saveDust(opened.wallet) : undefined;
    const message = error instanceof Error ? error.message.slice(0, 400) : "Midnight did not accept the transfer.";
    return { ok: false, detail: message, dustSnapshot: next };
  } finally {
    try {
      await opened?.wallet.stop?.();
    } catch {
      /* already closed */
    }
  }
}
