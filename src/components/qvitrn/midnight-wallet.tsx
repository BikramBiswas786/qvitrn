import { useEffect, useState } from "react";
import { classifyWallets, connectionDecision } from "@/lib/midnight/connector.mjs";
import { createPreviewWallet } from "@/lib/midnight/browser-wallet.mjs";
import { COMMITMENT } from "@/lib/midnight/commitment.mjs";
import { ProofServerPanel } from "@/components/qvitrn/proof-server";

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
  const unshielded = readField(await api.getUnshieldedAddress?.(), "unshieldedAddress");
  const dustAddress = readField(await api.getDustAddress?.(), "dustAddress");
  const dust = (await api.getDustBalance?.()) ?? {};
  const balances = (await api.getUnshieldedBalances?.()) ?? {};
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
  };
}

function CommitmentFacts() {
  return (
    <section className="mt-3 border border-line p-3 text-sm" data-testid="midnight-commitment">
      <p className="font-serif text-lg">What the contract stores</p>
      <p className="mt-1">
        Preview contract <span className="break-all font-mono text-xs">{COMMITMENT.address}</span> stores one 32-byte digest.
        The circuit named <span className="font-mono">commit</span> writes the bytes the caller passes. It does not hash a seal JSON, and it does not verify ML-DSA.
      </p>
      <p className="mt-2">The indexed call at block {COMMITMENT.block} stored SHA-256 of this sentence, with the newline, and of nothing else:</p>
      <p className="mt-1 whitespace-pre-wrap border border-line bg-paper p-2 font-mono text-xs">{COMMITMENT.sentence}</p>
      <p className="mt-2 break-all font-mono text-xs">{COMMITMENT.sha256}</p>
      <p className="mt-2">
        That is not the whole seal JSON. An epoch statement is a different SHA-256. Its preimage is the domain <span className="font-mono">qvitrn/midnight-epoch@1</span>, then the message, both public keys, both signatures, and the KEM public key and ciphertext. Each of those is prefixed with its length. The downloaded JSON file is not the preimage. The cell above does not hold an epoch statement. A native tNIGHT transfer does not put either hash inside the extrinsic.
      </p>
      <p className="mt-2">
        The Compact source is public: <a className="underline" href={COMMITMENT.source}>epoch-commit.compact</a> and <a className="underline" href={COMMITMENT.memberSource}>member-allowlist.compact</a>.
        The recorded cell is <a className="underline" href={COMMITMENT.evidence}>midnight-commitment.json</a>.
        This repository compiles those sources with Compact toolchain 0.36.1. The record is <a className="underline" href={COMMITMENT.build}>compact-build.json</a>.
        Run <span className="font-mono">node scripts/verify-build.mjs</span> to recompile and check the hashes.
        Address {COMMITMENT.address} is a legacy build, source match unproven. The indexed state contains this sentence's digest. It does not contain the verifier key from the current build. No new cell was deployed, because that needs proof server 9.0.2 and Docker.
      </p>
      <p className="mt-2">
        <a className="underline" href={`https://preview.midnightexplorer.com/tx/${COMMITMENT.callTx}`} target="_blank" rel="noreferrer">Indexed call {COMMITMENT.callTx.slice(0, 16)}…</a>
      </p>
    </section>
  );
}

export function midnightWalletConnected(): boolean {
  return Boolean(kept);
}

export async function submitAnchorFromWallet(digest: string): Promise<{ ok: boolean; tx?: string; detail: string; url?: string }> {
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
      ? `Submitted from the connected Preview wallet. Digest ${digest.slice(0, 16)}… is bound off-chain. The transfer moves 1 STAR of tNIGHT to your own address. It does not verify ML-DSA. Nothing is mainnet.`
      : `Submitted from the connected Preview wallet. The indexer has not returned a hash yet. Look up the unshielded address on the Preview explorer. Digest ${digest.slice(0, 16)}… is bound off-chain. Nothing is mainnet.`;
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
  const [browserWallet, setBrowserWallet] = useState<{ phrase: string; address: string } | null>(null);
  const [browserNote, setBrowserNote] = useState("");
  const [anchorLine, setAnchorLine] = useState(gate.line);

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

  async function connect(wallet: Found) {
    setBusy(wallet.rdns || wallet.name || "wallet");
    setNote("");
    setSigned("");
    try {
      const api = await wallet.connect("preview");
      if (typeof api.getConnectionStatus !== "function") {
        setNote("This wallet has no getConnectionStatus, so Preview cannot be confirmed. The session was not stored. Update Lace or 1AM and try again.");
        return;
      }
      const status = await api.getConnectionStatus();
      const decision = connectionDecision(status);
      if (!decision.ok) {
        setNote(decision.reason);
        return;
      }
      const next = await readView(api, wallet, "preview");
      kept = { api, view: next };
      setView(next);
      void pollAnchorGate();
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The wallet did not connect. If no popup appeared, allow popups for this site and press Connect again from this button.");
    } finally {
      setBusy("");
    }
  }

  function disconnect() {
    kept = null;
    setView(null);
    setSigned("");
    setNote("Disconnected in this page. The browser session is cleared. The extension keeps its own approval until you revoke it there.");
    void pollAnchorGate();
  }

  async function refresh() {
    if (!kept) return;
    setBusy("refresh");
    try {
      const status = await kept.api.getConnectionStatus?.();
      const decision = connectionDecision(status);
      if (!decision.ok) {
        kept = null;
        setView(null);
        setNote(decision.reason);
        window.dispatchEvent(new Event("qvitrn-midnight-wallet"));
        return;
      }
      const next = await readView(kept.api, { name: kept.view.label, rdns: kept.view.rdns, apiVersion: kept.view.apiVersion, connect: async () => kept!.api }, "preview");
      kept = { api: kept.api, view: next };
      setView(next);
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

  async function makeBrowserWallet() {
    setBusy("browser");
    setBrowserNote("");
    try {
      const next = await createPreviewWallet();
      setBrowserWallet(next);
      setBrowserNote("24-word phrase created only in this tab. Copy it now, then import it into Lace or 1AM (desktop Chrome/Edge), switch that wallet to Midnight Preview, reload this page, and press Connect. Never paste a recovery phrase into any website. This page cannot inject the extension.");
    } catch (cause) {
      setBrowserNote(cause instanceof Error ? cause.message : "The browser wallet could not be created.");
    } finally {
      setBusy("");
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
          <p className="font-mono text-xs">signData {view.signData ? "yes" : "no"} · makeTransfer {view.makeTransfer ? "yes" : "no"} · submitTransaction {view.submitTransaction ? "yes" : "no"}</p>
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
          {wallets.length ? (
            <div className="flex flex-col gap-2">
              {wallets.map((wallet) => (
                <button key={wallet.rdns || wallet.name} type="button" className="min-h-11 bg-seal px-3 font-mono text-xs text-seal-ink disabled:opacity-50" data-testid="midnight-connect" disabled={busy !== ""} onClick={() => void connect(wallet)}>{busy === (wallet.rdns || wallet.name) ? "Connecting" : `Connect ${wallet.name || wallet.rdns || "wallet"}`}</button>
              ))}
            </div>
          ) : (
            <p className="text-sm">No compatible Midnight wallet is injected. Install Lace or 1AM on desktop Chrome or Edge, switch it to Preview, and reload. Phone browsers cannot inject the extension.</p>
          )}
          <button type="button" className="mt-3 min-h-11 border border-line px-3 font-mono text-xs" data-testid="midnight-browser-wallet" disabled={busy !== ""} onClick={() => void makeBrowserWallet()}>{busy === "browser" ? "Creating" : "Create browser Preview wallet"}</button>
          {browserWallet ? (
            <div className="mt-2 text-sm" data-testid="midnight-browser-result">
              <p className="font-serif text-lg">1. Copy this phrase once</p>
              <p className="mt-1">24 words. The unshielded address is for the Preview faucet. The phrase is the secret. This page does not send it anywhere.</p>
              <p className="mt-2 break-all font-mono text-xs" data-testid="midnight-browser-address">{browserWallet.address}</p>
              <p className="mt-2" data-testid="midnight-browser-phrase">{browserWallet.phrase}</p>
            </div>
          ) : null}
          {browserNote ? <p className="mt-2 text-sm">{browserNote}</p> : null}
          <p className="mt-3 font-serif text-lg">2. Import it into Lace or 1AM, then connect</p>
          <ol className="mt-2 flex flex-col gap-1">
            <li>1. On desktop Chrome or Edge, install <a className="underline" href="https://www.lace.io/" target="_blank" rel="noreferrer">Lace</a> (<span className="font-mono">io.lace.wallet</span>) or 1AM (<span className="font-mono">com.midnight.1am</span>).</li>
            <li>2. In that wallet, switch the network to Midnight Preview.</li>
            <li>3. Reload. Every injected connector with API major version 4 gets its own Connect button. A fixed key such as mnLace is not required.</li>
            <li>4. A phone browser cannot inject a desktop extension, so Connect will not appear there.</li>
          </ol>
          <p className="mt-2">Seal, Verify, Vault, and Membership still run in this browser with no extension.</p>
          {rejected.length ? <p className="mt-2">An older connector is present ({rejected.map((wallet) => `${wallet.name || wallet.rdns || "wallet"} API ${wallet.apiVersion || "unknown"}`).join(", ")}). This desk connects API major version 4 only.</p> : null}
        </div>
      )}
      <ol className="mt-3 flex flex-col gap-1 text-sm">
        <li>1. Connect Lace or 1AM from the button above. The popup must open from that click. A phone browser cannot inject the desktop extension.</li>
        <li>2. Open the <a className="underline" href={FAUCET} target="_blank" rel="noreferrer">Preview faucet</a> and paste that address. The faucet sends test tNIGHT after its own captcha. Q-VITRN does not call the faucet for you. Testnet credit is not money.</li>
        <li>3. In the wallet, press Generate tDUST and confirm. Holding tNIGHT does not pay a fee until that registration lands. Then press Refresh balances.</li>
        <li>4. Cutting an epoch in this browser does not need a proof server. A Compact contract call still needs DUST above zero and, for Lace, a proof server on <span className="font-mono">localhost:6300</span>. This page does not start that server.</li>
      </ol>
      <p className="mt-3 text-sm text-muted">Preview is not mainnet. Disconnect clears only this page's memory of an extension session. Browser-created phrases must be imported into Lace or 1AM to connect and spend. This page never asks you to paste a recovery phrase.</p>
      <CommitmentFacts />
      <ProofServerPanel />
      {note ? <p className="mt-2 text-sm" data-testid="midnight-wallet-note">{note}</p> : null}
    </section>
  );
}
