import { useEffect, useState } from "react";
import { classifyWallets, connectionDecision, explainConnectError, within } from "@/lib/midnight/connector.mjs";
import { BIND_HASH_CELL, COMMITMENT, EPOCH_STATEMENT_CELL } from "@/lib/midnight/commitment.mjs";
import { provingDecision } from "@/lib/midnight/proving.mjs";
import { readProofServerUrl } from "@/lib/midnight/proof-server.mjs";
import { ProofServerPanel } from "./proof-server";
import { BindingRecord } from "./binding";

const FAUCET = "https://midnight-tmnight-preview.nethermind.dev/";
const SPECK = 10n ** 15n;

type Found = {
  name?: string;
  apiVersion?: string;
  rdns?: string;
  connect: (networkId: string) => Promise<Connected>;
};

type Connected = {
  getConnectionStatus?: () => Promise<{ status?: string; networkId?: string }>;
  getUnshieldedAddress?: () => Promise<unknown>;
  getDustAddress?: () => Promise<unknown>;
  getDustBalance?: () => Promise<{ balance?: bigint; cap?: bigint }>;
  getUnshieldedBalances?: () => Promise<Record<string, bigint>>;
  signData?: (data: Uint8Array | string, options?: { encoding?: string; keyType?: string }) => Promise<unknown>;
  makeTransfer?: (outputs: Array<{ kind: string; type: string; value: bigint; recipient: string }>, options?: { payFees?: boolean }) => Promise<{ tx?: string } | string>;
  submitTransaction?: (tx: string | { tx?: string }) => Promise<unknown>;
  getProvingProvider?: () => Promise<unknown>;
};

type View = {
  label: string;
  rdns: string;
  apiVersion: string;
  networkId: string;
  unshielded: string;
  dustAddress: string;
  balance: string;
  cap: string;
  night: string;
  dustSpeck: bigint | null;
  signData: boolean;
  makeTransfer: boolean;
  submitTransaction: boolean;
  walletProver: boolean;
};

let kept: { api: Connected; view: View } | null = null;

type AnchorGate = { ready: boolean; line: string; height: number | null; dustSpeck: bigint | null };
let gate: AnchorGate = {
  ready: false,
  line: "Connect a Preview wallet before anchoring.",
  height: null,
  dustSpeck: null,
};
let watchTimer = 0;

export function midnightAnchorGate(): AnchorGate {
  return gate;
}

function publishGate(next: AnchorGate) {
  gate = next;
  if (typeof window !== "undefined") window.dispatchEvent(new Event("qvitrn-midnight-wallet"));
}

async function pollAnchorGate() {
  let height: number | null = null;
  let indexerOk = false;
  try {
    const sent = await fetch("/api/midnight-status", { cache: "no-store" });
    const body = (await sent.json()) as { ok?: boolean; height?: number | null };
    if (body.ok && typeof body.height === "number") {
      height = body.height;
      indexerOk = true;
    }
  } catch {
    indexerOk = false;
  }
  if (kept) {
    try {
      const next = await readView(kept.api, { name: kept.view.label, rdns: kept.view.rdns, apiVersion: kept.view.apiVersion, connect: async () => kept!.api }, "preview");
      kept = { api: kept.api, view: next };
    } catch {
      /* keep the last reading */
    }
  }
  const dust = kept?.view.dustSpeck ?? null;
  const dustReady = typeof dust === "bigint" && dust > 0n;
  const ready = Boolean(kept) && dustReady && indexerOk;
  const line = !kept
    ? indexerOk
      ? `Connect a Preview wallet before anchoring. Indexer at block ${height}.`
      : "Waiting for the Preview indexer. The anchor stays off."
    : !indexerOk
      ? "Waiting for the Preview indexer. The anchor stays off."
      : !dustReady
        ? `waiting for DUST, indexer at block ${height}`
        : `DUST is above zero. Indexer at block ${height}.`;
  publishGate({ ready, line, height, dustSpeck: dust });
}

export function ensureMidnightWatch() {
  if (typeof window === "undefined" || watchTimer) return;
  void pollAnchorGate();
  watchTimer = window.setInterval(() => void pollAnchorGate(), 8_000);
}

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function readField(value: unknown, key: string) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && key in value) {
    const inner = (value as Record<string, unknown>)[key];
    if (typeof inner === "string") return inner;
  }
  return "";
}

function dustText(speck: bigint | undefined) {
  if (speck === undefined) return "unread";
  const whole = speck / SPECK;
  const rest = speck % SPECK;
  return rest === 0n ? `${whole.toString()} DUST` : `${whole.toString()} DUST + ${rest.toString()} SPECK`;
}

function injectedBag() {
  return (window as unknown as { midnight?: Record<string, Found> }).midnight;
}

async function readView(api: Connected, wallet: Found, networkId: string): Promise<View> {
  const unshielded = readField(
    await within(api.getUnshieldedAddress?.(), 12_000, "The wallet did not return an address within 12 seconds. Switch to Midnight Preview and press Connect again."),
    "unshieldedAddress",
  );
  const dustAddress = readField(await within(api.getDustAddress?.() ?? "", 6_000, "dust address unread").catch(() => ""), "dustAddress");
  const dust = (await within(api.getDustBalance?.() ?? {}, 6_000, "dust unread").catch(() => ({}))) as { balance?: bigint; cap?: bigint };
  const balances = (await within(api.getUnshieldedBalances?.() ?? {}, 6_000, "balance unread").catch(() => ({}))) as Record<string, bigint>;
  const night = Object.entries(balances)
    .map(([token, amount]) => `${token.slice(0, 18)} ${amount.toString()}`)
    .join(" · ");
  const speck = typeof dust.balance === "bigint" ? dust.balance : null;
  return {
    label: wallet.name || wallet.rdns || "Midnight wallet",
    rdns: wallet.rdns || "",
    apiVersion: wallet.apiVersion || "4",
    networkId,
    unshielded,
    dustAddress,
    balance: dustText(dust.balance),
    cap: dustText(dust.cap),
    night,
    dustSpeck: speck,
    signData: typeof api.signData === "function",
    makeTransfer: typeof api.makeTransfer === "function",
    submitTransaction: typeof api.submitTransaction === "function",
    walletProver: typeof api.getProvingProvider === "function",
  };
}

function CommitmentFacts() {
  return (
    <>
    <BindingRecord active="file-hash" />
    <section className="mt-3 border border-line p-3 text-sm [overflow-wrap:anywhere]" data-testid="midnight-commitment">
      <p className="font-serif text-lg">What is on Preview, and what is not</p>
      <p className="mt-2">The current check is bindHash. It recomputes one binding from the file hash and the statement. The application verifies ML-DSA-65 and SLH-DSA first. Compact does not verify those signatures.</p>
      <p className="mt-2">Indexed binding cell <span className="font-mono text-xs">{BIND_HASH_CELL.address}</span>. Call <a className="underline" href={`https://midnight-preview.subscan.io/extrinsic/0x${BIND_HASH_CELL.callTx}`}>block {BIND_HASH_CELL.callBlock}</a>. Network: Midnight Preview.</p>
      <p className="mt-2">The older commit cell is historical. Address <span className="font-mono text-xs">{COMMITMENT.address}</span> still holds the sentence digest. It did not check a signature. Source <a className="underline" href={COMMITMENT.source}>epoch-commit.compact</a>.</p>
      <p className="mt-2">A tNIGHT transfer is your own Lace or 1AM wallet authorizing a payment. It is not the receipt. Do not send a recovery phrase to this site. The later file-hash cell is <span className="font-mono text-xs">{EPOCH_STATEMENT_CELL.address}</span>.</p>
      <p className="mt-2">
        <a className="underline" href="/papers/bind-hash.compact">bind-hash.compact</a>
        {" · "}
        <a className="underline" href="/papers/midnight-binding.json">binding record</a>
        {" · "}
        <a className="underline" href="/papers/midnight-epoch-statement-seal.json">public receipt</a>
        {" · "}
        <a className="underline" href={`https://preview.midnightexplorer.com/tx/${COMMITMENT.callTx}`}>legacy call</a>
      </p>
    </section>
    </>
  );
}

export function midnightWalletConnected(): boolean {
  return Boolean(kept);
}

export async function submitAnchorFromWallet(digest: string): Promise<{ ok: boolean; tx?: string; detail: string; url?: string }> {
  const statement = digest.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(statement)) {
    return { ok: false, detail: "An anchor binds one 32-byte epoch statement. Cut the epoch first. Nothing was submitted." };
  }
  if (!kept) {
    return {
      ok: false,
      detail: `${gate.line} Nothing was submitted.`,
    };
  }
  if (!gate.ready) {
    return { ok: false, detail: `${gate.line} Nothing was submitted.` };
  }
  const api = kept.api;
  if (typeof api.makeTransfer !== "function" || typeof api.submitTransaction !== "function") {
    return { ok: false, detail: "This wallet does not expose makeTransfer and submitTransaction. The address can still be copied. A native transfer needs a current Lace or 1AM build on Preview. Nothing was submitted." };
  }
  const address = kept.view.unshielded;
  if (!address) {
    return { ok: false, detail: "The unshielded address is unread. Press Refresh balances. Nothing was submitted." };
  }
  const NATIVE = "0000000000000000000000000000000000000000000000000000000000000000";
  try {
    const made = await api.makeTransfer(
      [{ kind: "unshielded", type: NATIVE, value: 1n, recipient: address }],
      { payFees: true },
    );
    const txPayload = typeof made === "string" ? made : made?.tx || "";
    if (!txPayload) {
      return { ok: false, detail: "The wallet returned no transaction to submit. Nothing was sent." };
    }
    const submitted = await api.submitTransaction(txPayload);
    const hash = typeof submitted === "string" ? submitted.replace(/^0x/i, "") : typeof submitted === "object" && submitted && "txHash" in submitted ? String((submitted as { txHash?: string }).txHash || "").replace(/^0x/i, "") : "";
    const detail = hash
      ? `Wallet authorized a 1 STAR tNIGHT self-transfer. The statement is not inside it. The transfer does not verify the receipt. The indexed bindHash call is separate.`
      : `Wallet authorized a 1 STAR tNIGHT self-transfer. Statement ${statement} is not inside it. The indexer has not returned a hash yet. The legacy Compact cell was not written.`;
    return { ok: true, tx: hash || undefined, detail, url: hash ? `https://preview.midnightexplorer.com/tx/${hash}` : undefined };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "The wallet refused the transfer.";
    return { ok: false, detail: `${message} If DUST is zero, use the Preview faucet for tNIGHT, then Generate tDUST in the wallet. Refresh balances after that. A Compact contract call also needs a proof server on localhost:6300. This transfer does not.` };
  }
}

export function MidnightWallet({ statement }: { statement?: string }) {
  const [wallets, setWallets] = useState<Found[]>([]);
  const [rejected, setRejected] = useState<Found[]>([]);
  const [view, setView] = useState<View | null>(kept?.view ?? null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [signed, setSigned] = useState("");
  const [anchorLine, setAnchorLine] = useState(gate.line);
  const [provingLine, setProvingLine] = useState("");

  useEffect(() => {
    ensureMidnightWatch();
    const scan = () => {
      const found = classifyWallets(injectedBag());
      setWallets(found.compatible as Found[]);
      setRejected(found.rejected as Found[]);
    };
    scan();
    const timer = window.setInterval(scan, 1500);
    const onGate = () => {
      setAnchorLine(midnightAnchorGate().line);
      if (kept) setView(kept.view);
    };
    window.addEventListener("qvitrn-midnight-wallet", onGate);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("qvitrn-midnight-wallet", onGate);
    };
  }, []);

  async function connectNow() {
    if (busy) return;
    const found = classifyWallets(injectedBag());
    setWallets(found.compatible as Found[]);
    setRejected(found.rejected as Found[]);
    const first = (found.compatible as Found[])[0];
    if (!first) {
      setNote("No Lace or 1AM wallet was found. On a phone, open this page inside the 1AM browser. On a computer, install Lace or 1AM, switch it to Midnight Preview, reload, and press Connect again. This site never asks for the recovery phrase.");
      return;
    }
    await connect(first);
  }
  async function connect(wallet: Found) {
    setBusy(wallet.rdns || wallet.name || "wallet");
    setNote("");
    setSigned("");
    try {
      const api = await within(
        wallet.connect("preview"),
        20_000,
        "Lace or 1AM did not answer connect within 20 seconds. Approve the wallet prompt, or open this page inside the 1AM browser on PREV. Nothing was stored.",
      );
      let status: { status?: string; networkId?: string } | undefined;
      if (typeof api.getConnectionStatus === "function") {
        try {
          status = await within(api.getConnectionStatus(), 4_000, "status unread");
        } catch {
          status = undefined;
        }
      }
      const next = await readView(api, wallet, "preview");
      const decision = connectionDecision(status, next.unshielded);
      if (!decision.ok) {
        setNote(decision.reason);
        return;
      }
      const proving = provingDecision({ hasWalletProver: next.walletProver, proofServerUrl: readProofServerUrl() });
      kept = { api, view: next };
      setView(next);
      setProvingLine(proving.line);
      if (decision.reason) setNote(decision.reason);
      void pollAnchorGate();
    } catch (cause) {
      setNote(explainConnectError(cause));
    } finally {
      setBusy("");
    }
  }

  function disconnect() {
    kept = null;
    setView(null);
    setSigned("");
    setProvingLine("");
    setNote("Disconnected in this page. The browser session is cleared. The extension keeps its own approval until you revoke it there.");
    void pollAnchorGate();
  }

  async function refresh() {
    if (!kept) return;
    setBusy("refresh");
    try {
      let status: { status?: string; networkId?: string } | undefined;
      try {
        status = await within(kept.api.getConnectionStatus?.() ?? undefined, 4_000, "status unread");
      } catch {
        status = undefined;
      }
      const next = await readView(kept.api, { name: kept.view.label, rdns: kept.view.rdns, apiVersion: kept.view.apiVersion, connect: async () => kept!.api }, "preview");
      const decision = connectionDecision(status, next.unshielded || kept.view.unshielded);
      if (!decision.ok) {
        if (status?.networkId && status.networkId !== "preview") {
          kept = null;
          setView(null);
          setNote(decision.reason);
          window.dispatchEvent(new Event("qvitrn-midnight-wallet"));
          return;
        }
        setNote(decision.reason);
        return;
      }
      kept = { api: kept.api, view: next };
      setView(next);
      if (decision.reason) setNote(decision.reason);
      void pollAnchorGate();
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The wallet did not refresh.");
    } finally {
      setBusy("");
    }
  }

  async function signStatement() {
    if (!kept || !statement) return;
    if (typeof kept.api.signData !== "function") {
      setNote("This wallet has no signData. The address above is still yours. Cutting an epoch in the browser does not need signData. A Compact contract call needs a later wallet build and a local proof server on port 6300.");
      return;
    }
    setBusy("sign");
    setNote("");
    try {
      const payload = new TextEncoder().encode(`qvitrn/midnight-user-sign@1\n${statement}`);
      const raw = await kept.api.signData(payload);
      const bytes = raw instanceof Uint8Array ? raw : raw && typeof raw === "object" && "signature" in raw && (raw as { signature?: Uint8Array }).signature instanceof Uint8Array ? (raw as { signature: Uint8Array }).signature : null;
      if (!bytes) {
        setNote("The wallet returned a signature this desk cannot read. Nothing was submitted.");
        return;
      }
      setSigned(bytesToHex(bytes));
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The wallet refused the signature.");
    } finally {
      setBusy("");
    }
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNote("Address copied. Paste it into the Preview faucet. The faucet asks for a captcha. Q-VITRN cannot request tNIGHT for you.");
    } catch {
      setNote("Copy failed. Select the address and copy it yourself, then paste it into the faucet.");
    }
  }

  const dustEmpty = view?.dustSpeck === 0n;

  return (
    <section className="rounded-md border border-line p-3" data-testid="midnight-wallet">
      <p className="font-mono text-[11px] tracking-widest text-copper uppercase">Your wallet · Midnight Preview · not the operator</p>
      <p className="mt-1 text-sm">Connect Lace (<span className="font-mono">io.lace.wallet</span>) or 1AM (<span className="font-mono">com.midnight.1am</span>), connector API major version 4. The extension key is yours. Epoch keys cut on this page are separate and die with the tab.</p>
      {view ? (
        <div className="mt-3 flex flex-col gap-1 text-sm" data-testid="midnight-wallet-session">
          <p data-testid="midnight-wallet-id">{view.label} · {view.rdns || "rdns unread"} · API {view.apiVersion} · network {view.networkId}</p>
          <p className="break-all font-mono text-xs">Unshielded {view.unshielded || "unread"}</p>
          <p className="break-all font-mono text-xs">DUST address {view.dustAddress || "unread"}</p>
          <p>DUST balance {view.balance} · cap {view.cap}</p>
          <p className="break-all font-mono text-xs">Unshielded balances {view.night || "none read"}</p>
          <p className="font-mono text-xs">signData {view.signData ? "yes" : "no"} · makeTransfer {view.makeTransfer ? "yes" : "no"} · submitTransaction {view.submitTransaction ? "yes" : "no"} · wallet prover {view.walletProver ? "yes" : "no"}</p>
          {provingLine ? <p className="mt-2 text-sm" data-testid="midnight-proving">{provingLine}</p> : null}
          {dustEmpty || view?.dustSpeck == null ? (
            <p className="mt-2 border border-line px-2 py-2 text-sm" data-testid="midnight-dust-empty">
              {anchorLine}
            </p>
          ) : (
            <p className="mt-2 text-sm" data-testid="midnight-dust-ready">{anchorLine}</p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="min-h-11 rounded-md border border-line px-2 py-1 font-mono text-[11px]" disabled={!view.unshielded || busy !== ""} onClick={() => void copy(view.unshielded)}>Copy address</button>
            <button type="button" className="min-h-11 rounded-md border border-line px-2 py-1 font-mono text-[11px]" disabled={busy !== ""} onClick={() => void refresh()}>{busy === "refresh" ? "Refreshing" : "Refresh balances"}</button>
            {statement ? <button type="button" className="min-h-11 rounded-md border border-line px-2 py-1 font-mono text-[11px]" disabled={busy !== ""} onClick={() => void signStatement()}>{busy === "sign" ? "Signing" : "Sign statement"}</button> : null}
            <button type="button" className="min-h-11 rounded-md border border-line px-2 py-1 font-mono text-[11px]" onClick={disconnect}>Disconnect</button>
          </div>
          {signed ? <p className="mt-2 break-all font-mono text-xs">Signature {signed}</p> : null}
        </div>
      ) : (
        <div className="mt-3">
          <p className="text-sm" data-testid="wallet-extension-line">No extension is injected yet. On a phone, open this page in the 1AM app browser. On a computer, use Lace or 1AM on Chrome or Edge. This site never asks for the recovery phrase.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="min-h-11 border border-ink px-2 py-1 font-mono text-[11px]" disabled={busy !== ""} onClick={() => void connectNow()} data-testid="midnight-connect">
              {busy ? "Connecting…" : "Connect Lace or 1AM"}
            </button>
            <a className="min-h-11 border border-ink px-2 py-1 font-mono text-[11px]" href="https://chromewebstore.google.com/detail/lace/gafhhkghbfjjkeiendhlofajokpaflmk" target="_blank" rel="noreferrer">Install Lace</a>
            <a className="min-h-11 border border-ink px-2 py-1 font-mono text-[11px]" href="https://chromewebstore.google.com/detail/1am/xb4dpcookdgokjgfkfgfmbgfkfkbkjgp" target="_blank" rel="noreferrer">Install 1AM</a>
          </div>
          <p className="mt-2 text-sm" data-testid="wallet-no-phrase">
            Do not paste a recovery phrase on this site. Install Lace or 1AM, switch the extension to Midnight Preview, reload, and press Connect. The phrase never leaves your wallet.
          </p>
          {rejected.length ? (
            <p className="mt-1 text-sm">Rejected (wrong API version): {rejected.map((w) => w.rdns || w.name).join(", ")}</p>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-2">
            {wallets.map((w) => (
              <button key={w.rdns || w.name} type="button" className="min-h-11 rounded-md border border-line px-2 py-1 font-mono text-[11px]" disabled={busy !== ""} onClick={() => void connect(w)}>
                {busy === (w.rdns || w.name) ? "Connecting" : `Connect ${w.name || w.rdns}`}
              </button>
            ))}
          </div>
          {wallets.length === 0 ? <p className="mt-2 text-sm">No extension is injected yet. The Connect button above will look again. If none is found, install Lace or 1AM, switch it to Midnight Preview, and reload.</p> : null}
        </div>
      )}
      {note ? <p className="mt-2 text-sm">{note}</p> : null}
      <p className="mt-2 text-sm">
        Fund tNIGHT at <a className="underline" href={FAUCET} target="_blank" rel="noreferrer">the Preview faucet</a>, then Generate tDUST in the wallet panel. DUST is generated from registered Night UTXOs. First registration is retroactive.
      </p>
      <ProofServerPanel inWallet={Boolean(view?.walletProver)} />
      <CommitmentFacts />
    </section>
  );
}
