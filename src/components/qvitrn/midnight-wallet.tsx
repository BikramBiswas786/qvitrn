import { useEffect, useState } from "react";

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
  networkId: string;
  unshielded: string;
  dustAddress: string;
  balance: string;
  cap: string;
  night: string;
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

function listWallets(): Found[] {
  const bag = (window as unknown as { midnight?: Record<string, Found> }).midnight;
  if (!bag) return [];
  const rows = Object.values(bag).filter((wallet) => wallet && typeof wallet.connect === "function");
  rows.sort((a, b) => Number(b.rdns === "io.lace.wallet") - Number(a.rdns === "io.lace.wallet"));
  return rows;
}

async function readView(api: Connected, label: string, rdns: string): Promise<View> {
  const status = (await api.getConnectionStatus?.()) ?? {};
  const unshielded = readField(await api.getUnshieldedAddress?.(), "unshieldedAddress");
  const dustAddress = readField(await api.getDustAddress?.(), "dustAddress");
  const dust = (await api.getDustBalance?.()) ?? {};
  const balances = (await api.getUnshieldedBalances?.()) ?? {};
  const night = Object.entries(balances)
    .map(([token, amount]) => `${token.slice(0, 18)} ${amount.toString()}`)
    .join(" · ");
  return {
    label,
    rdns,
    networkId: status.networkId || "preview",
    unshielded,
    dustAddress,
    balance: dustText(dust.balance),
    cap: dustText(dust.cap),
    night,
  };
}

export function midnightWalletConnected(): boolean {
  return Boolean(kept);
}

export async function submitAnchorFromWallet(digest: string): Promise<{ ok: boolean; tx?: string; detail: string; url?: string }> {
  if (!kept) {
    return { ok: false, detail: "No wallet is connected. Connect Lace or 1AM above, fund the unshielded address at the Preview faucet, then Generate tDUST in the wallet." };
  }
  const api = kept.api;
  if (typeof api.makeTransfer !== "function" || typeof api.submitTransaction !== "function") {
    return { ok: false, detail: "This wallet build does not expose makeTransfer or submitTransaction. Use a current Lace or 1AM on Midnight Preview." };
  }
  const address = kept.view.unshielded;
  if (!address) {
    return { ok: false, detail: "Unshielded address is unread. Press Refresh balances." };
  }
  const NATIVE = "0000000000000000000000000000000000000000000000000000000000000000";
  try {
    const made = await api.makeTransfer(
      [{ kind: "unshielded", type: NATIVE, value: 1n, recipient: address }],
      { payFees: true },
    );
    const txPayload = typeof made === "string" ? made : made?.tx || "";
    if (!txPayload) {
      return { ok: false, detail: "The wallet returned no transaction to submit." };
    }
    const submitted = await api.submitTransaction(txPayload);
    const hash = typeof submitted === "string" ? submitted.replace(/^0x/i, "") : typeof submitted === "object" && submitted && "txHash" in submitted ? String((submitted as { txHash?: string }).txHash || "").replace(/^0x/i, "") : "";
    const detail = hash
      ? `Submitted from your connected wallet. Digest ${digest.slice(0, 16)}… is bound off-chain. The transfer itself carries 1 STAR of tNIGHT to your own address. Nothing is mainnet.`
      : `Submitted from your connected wallet. The indexer has not yet returned a hash. Look up ${address} on the Preview explorer. Digest ${digest.slice(0, 16)}… is bound off-chain. Nothing is mainnet.`;
    return { ok: true, tx: hash || undefined, detail, url: hash ? `https://preview.midnightexplorer.com/tx/${hash}` : undefined };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "The wallet refused the transfer.";
    return { ok: false, detail: `${message} If DUST is zero, open the faucet, paste your unshielded address, request tNIGHT, then in Lace press Generate tDUST and confirm. Refresh balances after that.` };
  }
}

export function MidnightWallet({ statement }: { statement?: string }) {
  const [wallets, setWallets] = useState<Found[]>([]);
  const [view, setView] = useState<View | null>(kept?.view ?? null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [signed, setSigned] = useState("");

  useEffect(() => {
    const scan = () => setWallets(listWallets());
    scan();
    const timer = window.setInterval(scan, 1500);
    return () => window.clearInterval(timer);
  }, []);

  async function connect(wallet: Found) {
    setBusy(wallet.name || "wallet");
    setNote("");
    setSigned("");
    try {
      const api = await wallet.connect("preview");
      const next = await readView(api, wallet.name || wallet.rdns || "Midnight wallet", wallet.rdns || "");
      if (next.networkId && next.networkId !== "preview") {
        setNote(`This wallet connected to ${next.networkId}, not preview. Disconnect and switch the wallet to Midnight Preview.`);
      }
      kept = { api, view: next };
      setView(next);
      window.dispatchEvent(new Event("qvitrn-midnight-wallet"));
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The wallet did not connect.");
    } finally {
      setBusy("");
    }
  }

  async function refresh() {
    if (!kept) return;
    setBusy("refresh");
    try {
      const next = await readView(kept.api, kept.view.label, kept.view.rdns);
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
      setNote("This wallet build has no signData. The address above is still yours. A contract call needs a later wallet build and a local proof server on port 6300.");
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
      setNote("Address copied. Paste it into the Preview faucet. The faucet asks for a captcha. This desk cannot request tNIGHT for you.");
    } catch {
      setNote("Copy failed. Select the address and copy it yourself.");
    }
  }

  return (
    <section className="rounded-md border border-line p-3" data-testid="midnight-wallet">
      <p className="font-mono text-[11px] tracking-widest text-copper uppercase">Your wallet · Midnight Preview · not the operator</p>
      <p className="mt-1 text-sm">Connect Lace (<span className="font-mono">io.lace.wallet</span>) or 1AM (<span className="font-mono">com.midnight.1am</span>). The signature is your key. The epoch keys in this tab are separate and die with the tab.</p>
      {view ? (
        <div className="mt-3 flex flex-col gap-1 text-sm">
          <p>{view.label} · {view.rdns || "rdns unread"} · network {view.networkId}</p>
          <p className="break-all font-mono text-xs">Unshielded {view.unshielded || "unread"}</p>
          <p className="break-all font-mono text-xs">DUST address {view.dustAddress || "unread"}</p>
          <p>DUST balance {view.balance} · cap {view.cap}</p>
          <p className="break-all font-mono text-xs">Unshielded balances {view.night || "none read"}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="rounded-md border border-line px-2 py-1 font-mono text-[11px]" disabled={!view.unshielded || busy !== ""} onClick={() => void copy(view.unshielded)}>Copy address</button>
            <button type="button" className="rounded-md border border-line px-2 py-1 font-mono text-[11px]" disabled={busy !== ""} onClick={() => void refresh()}>{busy === "refresh" ? "Reading" : "Refresh balances"}</button>
            <button type="button" className="rounded-md border border-line px-2 py-1 font-mono text-[11px]" disabled={!statement || busy !== ""} onClick={() => void signStatement()}>{busy === "sign" ? "Waiting for the wallet" : "Sign this epoch statement"}</button>
          </div>
          {signed ? <p className="mt-2 break-all font-mono text-xs">Wallet signature {signed}. This is not an extrinsic. The indexer has no hash for it.</p> : null}
        </div>
      ) : wallets.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {wallets.map((wallet) => (
            <button key={wallet.rdns || wallet.name} type="button" className="min-h-11 rounded-md bg-[#e85d04] px-3 font-mono text-xs text-[#1a0d09] disabled:opacity-50" disabled={busy !== ""} onClick={() => void connect(wallet)}>
              {busy === (wallet.name || "wallet") ? "Waiting for approval" : `Connect ${wallet.name || wallet.rdns}`}
            </button>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-sm">No Midnight wallet is injected on this page. Install <a className="underline" href="https://www.lace.io/" target="_blank" rel="noreferrer">Lace</a> in Chrome or Edge, switch it to Preview, then reload. A phone browser cannot inject the extension.</p>
      )}
      <ol className="mt-3 flex flex-col gap-1 text-sm">
        <li>1. Connect. The unshielded address is the one the faucet accepts. It starts with <span className="font-mono">mn_addr_</span>.</li>
        <li>2. Open the <a className="underline" href={FAUCET} target="_blank" rel="noreferrer">Preview faucet</a>, paste that address, and request tNIGHT. The faucet sends about 5000 tNIGHT after the captcha.</li>
        <li>3. In Lace, press Generate tDUST and confirm. Holding tNIGHT does not pay a fee. Registration is what starts DUST. Then press Refresh balances.</li>
        <li>4. A contract call still needs DUST above zero and, for Lace, a proof server on <span className="font-mono">localhost:6300</span>.</li>
      </ol>
      <p className="mt-3 text-sm text-muted">The commitment contract is <a className="underline" href="/papers/epoch-commit.compact">epoch-commit.compact</a>, deployed at <a className="underline break-all" href="/papers/midnight-commitment.json">6847a6bf312f1eb46d07f0bc8277b3426949390170b0efa2d2bc1913fa9a0e17</a>. It stores SHA-256 6703ccf7091af2fe3a09b8b7e27811ba14edc8b17e930571f685e7654fe66a2b and the public cell matches. It does not verify ML-DSA. A visitor still cannot send a contract call from this page. The thirty-two indexed transfers were paid by the funded Preview address. Anchor uses Lace or 1AM when one is connected. It does not use a server seed.</p>
      {note ? <p className="mt-2 text-sm">{note}</p> : null}
    </section>
  );
}
