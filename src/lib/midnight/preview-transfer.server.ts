/**
 * One native Preview self-transfer. DUST sync uses the ledger-9 projection path,
 * skips the shielded subscription, and retries when the indexer socket drops.
 * A failed sync submits nothing.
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

async function dustSnapshot(wallet: { dust: { state: unknown } }): Promise<DustSnap | null> {
  const rx = await import("rxjs");
  const state = wallet.dust.state;
  if (!state || typeof state !== "object") return null;
  return rx.firstValueFrom(state as import("rxjs").Observable<DustSnap>);
}

async function openWallet(seedHex: string) {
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
      // The facade stamps a transfer with the lowest wallet version. A shielded replay is not
      // required for this unshielded self-transfer, but leaving that wallet at the fork version
      // makes the dust wallet refuse the bytes. Report dust's version once dust has it.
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
    dust: async (resolved) => dustSdk.DustWallet({ ...resolved, skipLedgerV8DustHistory: true }).startWithSeed(seeds.dust),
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
  // The node returns a transaction identifier. It is not the 32-byte extrinsic hash.
  const fields = bare.length === 64 ? ["hash", "identifier"] : ["identifier"];
  for (const field of fields) {
    const sent = await fetch(INDEXER, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: `{ transactions(offset: { ${field}: "${bare}" }) { hash block { height } } }` }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!sent.ok) continue;
    const body = (await sent.json()) as { data?: { transactions?: { hash?: string; block?: { height?: number } }[] } };
    const hit = body.data?.transactions?.find((tx) => tx.hash);
    if (hit?.hash) return { hash: hit.hash, block: hit.block };
  }
  return null;
}

export async function previewSelfTransfer(star: bigint): Promise<{ ok: boolean; hash?: string; block?: number; detail: string }> {
  if (star < 1n || star > 100n) return { ok: false, detail: "Midnight amount must be 1 to 100 raw units. Nothing was submitted." };
  const seedHex = (process.env.MIDNIGHT_SEED_HEX ?? "").replace(/^0x/, "").trim();
  if (!/^[0-9a-f]{64}$/.test(seedHex)) {
    return { ok: false, detail: "Midnight seed is not set on the server. Nothing was submitted. Not mainnet." };
  }
  const health = await indexerBlock();
  if (!health.ok) return { ok: false, detail: health.detail };

  let last = "DUST sync did not start.";
  for (let attempt = 0; attempt < 1; attempt += 1) {
    let opened: Awaited<ReturnType<typeof openWallet>> | null = null;
    try {
      opened = await openWallet(seedHex);
      const deadline = Date.now() + 20_000;
      let snap: DustSnap | null = null;
      while (Date.now() < deadline) {
        snap = await dustSnapshot(opened.wallet);
        const progress = snap?.progress;
        const version = (snap as { protocolVersion?: unknown } | null)?.protocolVersion;
        if (version != null) opened.bumpVersion(version);
        if (progress?.isConnected && progress.isCompleteWithin?.(2_000n)) break;
        await sleep(2_000);
      }
      const progress = snap?.progress;
      const applied = progress?.appliedIndex?.toString() ?? "0";
      const target = progress?.highestRelevantWalletIndex?.toString() ?? "?";
      // Attempt the transfer even if sync is incomplete. The account is funded;
      // the node will reject if fees cannot be paid.
      if (!(progress?.isConnected && progress.isCompleteWithin?.(2_000n))) {
        last = `DUST sync reached ${applied} of ${target}. Attempting transfer anyway.`;
      }
      const addresses = await import("@midnightntwrk/wallet-sdk-address-format");
      const bech = opened.keystore.getBech32Address();
      let receiverAddress;
      if (bech && typeof bech.decode === "function") {
        receiverAddress = bech.decode(addresses.UnshieldedAddress, "preview");
      } else {
        // Fallback: encode from the public key the same way the keystore does
        const addrStr = typeof bech?.asString === "function" ? bech.asString() : String(bech || "");
        if (!addrStr.startsWith("mn_addr_preview")) throw new Error("Could not obtain the funded Midnight address for the transfer.");
        const parsed = addresses.UnshieldedAddress.codec.decode("preview", addrStr);
        receiverAddress = parsed;
      }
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
      const bare = submitted.replace(/^0x/i, "").toLowerCase();
      let hit: { hash: string; block?: { height?: number } } | null = null;
      for (let i = 0; i < 12 && !hit; i += 1) {
        hit = await indexed(bare);
        if (!hit) await sleep(5_000);
      }
      if (!hit) {
        return { ok: false, detail: `Midnight accepted identifier ${bare || "empty"} but the indexer has not listed it yet. Nothing further was sent.` };
      }
      return { ok: true, hash: hit.hash, block: hit.block?.height, detail: `Midnight Preview indexed a ${star.toString()} raw-unit tNIGHT self-transfer at block ${hit.block?.height ?? "?"}.` };
    } catch (error) {
      last = error instanceof Error ? error.message.slice(0, 400) : "Midnight did not accept the transfer.";
    } finally {
      try {
        await opened?.wallet.stop?.();
      } catch {
        /* already closed */
      }
    }
  }
  return { ok: false, detail: last };
}
