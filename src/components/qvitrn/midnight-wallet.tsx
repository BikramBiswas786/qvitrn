import { useEffect, useState } from "react";
import { classifyWallets, connectionDecision } from "@/lib/midnight/connector.mjs";
import { accountFromPhrase, createPreviewWallet } from "@/lib/midnight/browser-wallet.mjs";
import { COMMITMENT } from "@/lib/midnight/commitment.mjs";
import { readUnshielded } from "@/lib/midnight/preview-balance.mjs";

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

type PublicBalance = {
  ok: boolean;
  detail: string;
  night?: string;
  raw?: string;
  registeredForDust?: boolean;
  tx?: string;
  block?: number;
  url?: string;
};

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
        This repository did not recompile those sources, so the bytecode on Preview is not proven identical to the file by a build here.
        Compact persistentHash is SHA-256. The membership desk on this site uses a different SHA-256 and is not that circuit.
      </p>
      <p className="mt-2">
        <a className="underline" href={`https://preview.midnightexplorer.com/tx/${COMMITMENT.callTx}`} target="_blank" rel="noreferrer">Indexed call {COMMITMENT.callTx.slice(0, 16)}…</a>
      </p>
    </section>
  );
}

function PhraseAccount() {
  const [phrase, setPhrase] = useState("");
  const [lookup, setLookup] = useState("");
  const [opened, setOpened] = useState("");
  const [row, setRow] = useState<PublicBalance | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");

  async function show(address: string) {
    const next = (await readUnshielded(address)) as PublicBalance;
    setRow(next);
    setNote(next.detail);
  }

  async function openPhrase() {
    setBusy("phrase");
    setNote("");
    setRow(null);
    try {
      const account = await accountFromPhrase(phrase);
      setPhrase("");
      setOpened(account.address);
      setLookup(account.address);
      await show(account.address);
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The phrase did not open an account. Nothing was sent.");
    } finally {
      setBusy("");
    }
  }

  async function readTyped() {
    setBusy("lookup");
    setNote("");
    setOpened("");
    try {
      await show(lookup.trim());
    } finally {
      setBusy("");
    }
  }

  function forget() {
    setPhrase("");
    setOpened("");
    setRow(null);
    setNote("Cleared from this page. If you imported the same phrase into Lace or 1AM, that copy is still in the extension until you remove it there.");
  }

  return (
    <div className="mt-3 border border-line p-3" data-testid="midnight-phrase-account">
      <p className="font-serif text-lg">Open an account the way a wallet does</p>
      <p className="mt-1">Paste a 24-word Preview phrase, or paste an address that starts with <span className="font-mono">mn_addr_preview</span>. The phrase is used in this tab to derive the address, then the field is cleared. It is not sent to a server. A lookup reads the public indexer only.</p>
      <label className="mt-2 block text-sm">
        24-word phrase
        <textarea className="mt-1 min-h-20 w-full border border-line bg-paper p-2 font-mono text-xs" autoComplete="off" spellCheck={false} value={phrase} onChange={(event) => setPhrase(event.target.value)} />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 bg-seal px-3 font-mono text-xs text-seal-ink disabled:opacity-50" data-testid="midnight-open-phrase" disabled={busy !== "" || phrase.trim() === ""} onClick={() => void openPhrase()}>{busy === "phrase" ? "Opening" : "Open this phrase"}</button>
        <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" disabled={busy !== "" || opened === ""} onClick={forget}>Forget phrase</button>
      </div>
      <label className="mt-3 block text-sm">
        Or look up a public address
        <input className="mt-1 w-full border border-line bg-paper px-2 py-1 font-mono text-xs" value={lookup} onChange={(event) => setLookup(event.target.value)} spellCheck={false} autoComplete="off" />
      </label>
      <button type="button" className="mt-2 min-h-11 border border-ink px-3 font-mono text-xs disabled:opacity-50" data-testid="midnight-lookup-address" disabled={busy !== "" || lookup.trim() === ""} onClick={() => void readTyped()}>{busy === "lookup" ? "Reading Preview" : "Read Preview balance"}</button>
      {opened ? <p className="mt-2 break-all font-mono text-xs" data-testid="midnight-phrase-address">Account {opened}</p> : null}
      {row?.ok ? (
        <div className="mt-2 text-sm" data-testid="midnight-phrase-balance">
          <p>{row.night} · {row.raw} STAR · DUST registration {row.registeredForDust ? "on" : "off"}</p>
          {row.url ? <p className="mt-1"><a className="underline" href={row.url} target="_blank" rel="noreferrer">Funding transaction</a>{row.block ? ` · block ${row.block}` : ""}</p> : null}
          {row.registeredForDust ? null : <p className="mt-1">DUST is not registered, so this page will not send a transfer. Import the phrase into Lace or 1AM, switch to Preview, and press Generate DUST there. Then use Connect above.</p>}
        </div>
      ) : null}
      {note ? <p className="mt-2 text-sm" data-testid="midnight-phrase-note">{note}</p> : null}
    </div>
  );
}

export function midnightWalletConnected(): boolean {
  return Boolean(kept);
}

export async function submitAnchorFromWallet(digest: string): Promise<{ ok: boolean; tx?: string; detail: string; url?: string }> {
  if (!kept) {
    return {
      ok: false,
      detail: "No Preview wallet is connected. Install Lace or 1AM on a desktop browser, switch it to Midnight Preview, and press Connect. A phone browser cannot inject that extension. Nothing was submitted.",
    };
  }
  const api = kept.api;
  if (kept.view.dustSpeck === 0n) {
    return {
      ok: false,
      detail: "DUST is zero, so this transfer was not sent. Copy the unshielded address, request tNIGHT at the Preview faucet, then press Generate DUST in the wallet and confirm. Q-VITRN does not request faucet funds or generate DUST. Refresh balances, then try again.",
    };
  }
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
    return { ok: false, detail: `${message} If DUST is zero, use the Preview faucet for tNIGHT, then Generate DUST in the wallet. Refresh balances after that. A Compact contract call also needs a proof server on localhost:6300. This transfer does not.` };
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

  useEffect(() => {
    const scan = () => {
      const found = classifyWallets(injectedBag());
      setWallets(found.compatible as Found[]);
      setRejected(found.rejected as Found[]);
    };
    scan();
    const timer = window.setInterval(scan, 1500);
    return () => window.clearInterval(timer);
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
      window.dispatchEvent(new Event("qvitrn-midnight-wallet"));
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
    window.dispatchEvent(new Event("qvitrn-midnight-wallet"));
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
      setBrowserNote("Phrase created in this tab. Copy it now. Import it into Lace or 1AM, switch that wallet to Preview, reload, then press Connect. This page cannot inject the extension for you.");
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
          {dustEmpty ? (
            <p className="mt-2 border border-line px-2 py-2 text-sm" data-testid="midnight-dust-empty">
              DUST is zero. A transfer will not be sent until the wallet has DUST. Open the faucet, request tNIGHT, then press Generate DUST in the wallet. Refresh here after the wallet shows a balance.
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="min-h-11 rounded-md border border-line px-2 py-1 font-mono text-[11px]" disabled={!view.unshielded || busy !== ""} onClick={() => void copy(view.unshielded)}>Copy address</button>
            <button type="button" className="min-h-11 rounded-md border border-line px-2 py-1 font-mono text-[11px]" disabled={busy !== ""} onClick={() => void refresh()}>{busy === "refresh" ? "Reading" : "Refresh balances"}</button>
            <button type="button" className="min-h-11 rounded-md border border-line px-2 py-1 font-mono text-[11px]" disabled={!statement || busy !== ""} onClick={() => void signStatement()}>{busy === "sign" ? "Waiting for the wallet" : "Sign this epoch statement"}</button>
            <button type="button" className="min-h-11 rounded-md border border-line px-2 py-1 font-mono text-[11px]" data-testid="midnight-disconnect" onClick={disconnect}>Disconnect</button>
          </div>
          {signed ? <p className="mt-2 break-all font-mono text-xs">Wallet signature recorded in this page only. This is not an extrinsic and not a chain verification of ML-DSA.</p> : null}
        </div>
      ) : wallets.length ? (
        <div className="mt-3 flex flex-col gap-2">
          <p className="text-sm">{wallets.length > 1 ? "More than one compatible wallet is installed. Choose one. This page will not pick for you." : "One compatible wallet is installed. Connect it from this button so the wallet can open its approval window."}</p>
          <div className="flex flex-wrap gap-2">
            {wallets.map((wallet) => (
              <button key={wallet.rdns || wallet.name} type="button" className="min-h-11 rounded-md bg-[#e85d04] px-3 font-mono text-xs text-[#1a0d09] disabled:opacity-50" disabled={busy !== ""} onClick={() => void connect(wallet)}>
                {busy === (wallet.rdns || wallet.name || "wallet") ? "Waiting for approval" : `Connect ${wallet.name || wallet.rdns} · API ${wallet.apiVersion}`}
              </button>
            ))}
          </div>
          <PhraseAccount />
        </div>
      ) : (
        <div className="mt-3 text-sm" data-testid="midnight-no-wallet">
          <p>No compatible wallet is injected. This is not a failed signature and nothing was submitted.</p>
          <div className="mt-3 border border-line p-3" data-testid="midnight-browser-wallet">
            <p className="font-serif text-lg">1. Create a Preview wallet in this browser</p>
            <p className="mt-1">24 words. The unshielded address is for the Preview faucet. The phrase is the secret. This page does not send it anywhere.</p>
            <button type="button" className="mt-2 min-h-11 bg-seal px-3 font-mono text-xs text-seal-ink disabled:opacity-50" disabled={busy !== ""} onClick={() => void makeBrowserWallet()}>{busy === "browser" ? "Creating" : "Create a Preview wallet"}</button>
            {browserWallet ? (
              <div className="mt-2 break-all font-mono text-xs">
                <p data-testid="midnight-browser-address">{browserWallet.address}</p>
                <p className="mt-2" data-testid="midnight-browser-phrase">{browserWallet.phrase}</p>
              </div>
            ) : null}
            {browserNote ? <p className="mt-2">{browserNote}</p> : null}
          </div>
          <p className="mt-3 font-serif text-lg">2. Import it into Lace or 1AM, then connect</p>
          <ol className="mt-2 flex flex-col gap-1">
            <li>1. On desktop Chrome or Edge, install <a className="underline" href="https://www.lace.io/" target="_blank" rel="noreferrer">Lace</a> (<span className="font-mono">io.lace.wallet</span>) or 1AM (<span className="font-mono">com.midnight.1am</span>).</li>
            <li>2. In that wallet, switch the network to Midnight Preview.</li>
            <li>3. Reload. Every injected connector with API major version 4 gets its own Connect button. A fixed key such as mnLace is not required.</li>
            <li>4. A phone browser cannot inject a desktop extension, so Connect will not appear there.</li>
          </ol>
          <p className="mt-2">Seal, Verify, Vault, and Membership still run in this browser with no extension.</p>
          {rejected.length ? <p className="mt-2">An older connector is present ({rejected.map((wallet) => `${wallet.name || wallet.rdns || "wallet"} API ${wallet.apiVersion || "unknown"}`).join(", ")}). This desk connects API major version 4 only.</p> : null}
          <PhraseAccount />
        </div>
      )}
      <ol className="mt-3 flex flex-col gap-1 text-sm">
        <li>1. Connect Lace or 1AM from the button. The popup has to open from that click. Or open a 24-word phrase on this page to read the public balance. The phrase does not submit.</li>
        <li>2. Open the <a className="underline" href={FAUCET} target="_blank" rel="noreferrer">Preview faucet</a> and paste that address. The faucet sends test tNIGHT after its own captcha. Q-VITRN does not call the faucet for you. Testnet credit is not money.</li>
        <li>3. In the wallet, press Generate DUST and confirm. Holding tNIGHT does not pay a fee until that generation lands. Then press Refresh balances.</li>
        <li>4. Cutting an epoch in this browser does not need a proof server. A Compact contract call still needs DUST above zero and, for Lace, a proof server on <span className="font-mono">localhost:6300</span>. This page does not start that server.</li>
      </ol>
      <p className="mt-3 text-sm text-muted">Preview is not mainnet. Disconnect clears only this page's memory of an extension session. A phrase opened on this page is not an extension session and cannot submit a transfer from here.</p>
      <CommitmentFacts />
      {note ? <p className="mt-2 text-sm" data-testid="midnight-wallet-note">{note}</p> : null}
    </section>
  );
}
