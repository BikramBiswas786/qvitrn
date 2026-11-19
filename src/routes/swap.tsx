import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { WalletBar, useUserWallet } from "@/components/qvitrn/quick-run";
import { postRail, readSeat, sha384Hex, type RailResult, type Seat, SEATS } from "@/lib/rail/client";
import { entityAddress, walletProvider } from "@/lib/qvitrn/wallet";
import { TOKEN_ID } from "@/lib/qvitrn/constants";
import paper from "../../public/papers/hbar-swap.json" with { type: "json" };

export const Route = createFileRoute("/swap")({ component: SwapPage });

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
const CHAIN = "0x128";
const SWAP_SELECTOR = "0x8119c065";
const ASSOCIATE_SELECTOR = "0x49146bde";
const HTS = "0x0000000000000000000000000000000000000167";

function word(hex: string) {
  return hex.replace(/^0x/, "").toLowerCase().padStart(64, "0");
}

function SwapPage() {
  const w = useUserWallet();
  const [stock, setStock] = useState<number | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  const [hbar, setHbar] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [hash, setHash] = useState("");
  const [busy, setBusy] = useState(false);
  const amount = 1;
  const [seat, setSeat] = useState<Seat>(SEATS[0]);
  const [railBusy, setRailBusy] = useState(false);
  const [rail, setRail] = useState<RailResult | null>(null);

  useEffect(() => {
    const sync = () => setSeat(readSeat());
    sync();
    window.addEventListener("qvitrn-seat", sync);
    return () => window.removeEventListener("qvitrn-seat", sync);
  }, []);

  async function railSwap() {
    setRailBusy(true);
    setRail(null);
    try {
      const current = readSeat();
      setSeat(current);
      const digest = await sha384Hex(`swap|${current.id}|${current.chain}|${Date.now()}`);
      setRail(await postRail({ action: "swap", kind: "swap", label: "QVUSD on " + current.chain, digest, amount: 1 }));
    } catch {
      setRail({ ok: false, chain: seat.chain, kind: "swap", seat: seat.id, digest: "", detail: "The desk could not reach the rail." });
    } finally {
      setRailBusy(false);
    }
  }


  useEffect(() => {
    void fetch(`${MIRROR}/accounts/${paper.contractId}/tokens?token.id=${TOKEN_ID}&limit=1`)
      .then((r) => r.json())
      .then((b: { tokens?: { balance: number }[] }) => setStock(b.tokens?.[0]?.balance ?? 0))
      .catch(() => setStock(null));
  }, [hash]);

  useEffect(() => {
    if (!w.evm) return;
    void fetch(`${MIRROR}/accounts/${w.evm}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { balance?: { balance?: number; tokens?: { token_id: string; balance: number }[] } } | null) => {
        if (!b?.balance) return;
        setHbar((b.balance.balance ?? 0) / 1e8);
        setHeld(b.balance.tokens?.find((t) => t.token_id === TOKEN_ID)?.balance ?? 0);
      })
      .catch(() => undefined);
  }, [w.evm, hash]);

  async function send(to: string, data: string, value?: bigint, gas = "0xf4240") {
    const provider = await walletProvider();
    if (!provider?.request) throw new Error("No wallet in this browser. Connect MetaMask, or use the browser wallet on this page.");
    try {
      await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN }] });
    } catch {
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [{ chainId: CHAIN, chainName: "Hedera Testnet", nativeCurrency: { name: "HBAR", symbol: "HBAR", decimals: 18 }, rpcUrls: ["https://testnet.hashio.io/api"], blockExplorerUrls: ["https://hashscan.io/testnet"] }],
      });
    }
    const from = w.evm;
    if (!from) throw new Error("Connect the wallet first.");
    const tx: Record<string, string> = { from, to, data, gas };
    if (value) tx.value = "0x" + value.toString(16);
    const sent = await provider.request({ method: "eth_sendTransaction", params: [tx] });
    if (typeof sent !== "string") throw new Error("The wallet did not send the transaction.");
    return sent;
  }

  async function associate() {
    if (!w.evm) return;
    setBusy(true);
    setNote("Associating QVUSD. Confirm it in the wallet.");
    try {
      const data = ASSOCIATE_SELECTOR + word(w.evm) + word(entityAddress(TOKEN_ID));
      const sent = await send(HTS, data);
      setHash(sent);
      setNote("Association submitted. If the wallet already holds QVUSD, this step was already done.");
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Association stopped.");
    } finally {
      setBusy(false);
    }
  }

  async function swap() {
    setBusy(true);
    setNote(`Swapping ${amount} HBAR for ${amount * paper.qvusdPerHbar} QVUSD. Confirm it in the wallet. If it reverts, the HBAR stays with you.`);
    try {
      const sent = await send(paper.contractEvm, SWAP_SELECTOR, BigInt(amount) * 10n ** 18n, "0x249f0");
      setHash(sent);
      setNote(`Submitted. ${amount} HBAR for ${amount * paper.qvusdPerHbar} QVUSD, or the transaction reverts and you keep the HBAR.`);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Swap stopped.");
    } finally {
      setBusy(false);
    }
  }

  if (seat.chain === "midnight") {
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-10" data-page="swap">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Midnight Preview</p>
        <h1 className="font-serif text-4xl">This seat has no token swap.</h1>
        <ul className="grid gap-2 text-sm sm:grid-cols-3">
          <li className="border border-line px-3 py-2"><strong>What this page does.</strong> It tells you this seat does not sell a token.</li>
          <li className="border border-line px-3 py-2"><strong>What you need.</strong> Nothing. A Preview wallet only if you later ask for a transfer.</li>
          <li className="border border-line px-3 py-2"><strong>What you get.</strong> The epoch tools on Seal and Membership. A transfer link only after a connected wallet sends one.</li>
        </ul>
        <p className="text-sm">Open Start and press Run to cut an epoch in this browser. The faucet and Generate DUST happen in Lace or 1AM, not on this page.</p>
      </main>
    );
  }
  if (seat.chain === "starknet") {
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-10" data-page="swap">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Starknet Sepolia</p>
        <h1 className="font-serif text-4xl">This seat has no token swap.</h1>
        <p className="text-sm">Open Start and press Run. The desk account submits on Sepolia. This page does not sell a token.</p>
      </main>
    );
  }
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10" data-page="swap">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Testnet</p>
        <h1 className="mt-2 font-serif text-4xl">Swap HBAR for QVUSD in one transaction</h1>
        <p className="mt-2 text-sm text-muted">Testnet credit for the desk services. Visible on every product page.</p>
        <p className="mt-4 text-lg leading-relaxed">
          A judge or a developer who already has testnet HBAR can buy the test token here. {paper.qvusdPerHbar} QVUSD per 1 HBAR.
          One transaction. If the contract cannot pay, the transaction reverts and the HBAR stays in the wallet.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          A receipt link is shown only after the network lists the transaction. Nothing is mainnet.{" "}
          <Link className="underline" to="/rails">Verified hashes</Link>
        </p>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          This is not a market and not a DEX. The rate does not move. QVUSD is not a dollar. There is no cash-out: HBAR paid in stays in the
          contract. Each address can buy at most {paper.maxQvusdPerAddress} QVUSD ({paper.maxHbarPerTx} HBAR per transaction). Contract{" "}
          <a className="underline" href={`https://hashscan.io/testnet/contract/${paper.contractId}`}>{paper.contractId}</a>
          {stock === null ? "" : ` · about ${stock.toLocaleString()} QVUSD left`}.
        </p>
      </header>

      <section className="flex flex-col gap-3 border border-line p-4">
        <h2 className="font-serif text-2xl">Swap on {seat.name}'s chain</h2>
        <p className="text-sm">
          Hedera writes the receipt on topic 0.0.11345042. The HBAR purchase below buys token 0.0.11345194. That purchase is one Hedera transaction.
        </p>
        <button type="button" className="min-h-11 w-fit bg-[#e85d04] px-3 font-mono text-xs text-[#1a0d09] disabled:opacity-50" disabled={railBusy} onClick={() => void railSwap()}>
          {railBusy ? "Waiting for the chain" : `Execute swap on ${seat.chain}`}
        </button>
        {rail ? (
          <p className="text-sm">
            {rail.detail}{" "}
            {rail.ok && rail.url && rail.tx ? <a className="break-all underline" href={rail.url} target="_blank" rel="noreferrer">{rail.tx}</a> : null}
          </p>
        ) : null}
      </section>

      <section className="flex flex-col gap-3 border border-line p-4">
        <h2 className="font-serif text-2xl">1. Connect</h2>
        <WalletBar w={w} />
        <p className="text-sm text-muted">
          Need HBAR first? The Hedera portal gives testnet HBAR. This page does not. The one-time faucet sends 0.5 HBAR, which covers a fee but not this 1 HBAR purchase.{" "}
          <a className="underline" href="https://portal.hedera.com/" target="_blank" rel="noreferrer">portal.hedera.com</a>
          {hbar === null ? "" : ` · this wallet shows ${hbar.toFixed(4)} HBAR and ${held ?? 0} QVUSD.`}
        </p>
      </section>

      <section className="flex flex-col gap-3 border border-line p-4">
        <h2 className="font-serif text-2xl">2. Associate, then swap</h2>
        <p className="text-sm">
          If this wallet has never held QVUSD, associate token {TOKEN_ID} first. Then swap 1 HBAR for {paper.qvusdPerHbar} QVUSD.
        </p>
        {!w.evm ? <p className="text-sm">Connect a wallet before associating or swapping. The buttons stay off until that wallet is here.</p> : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="min-h-11 border border-ink px-3 py-1 font-mono text-xs disabled:opacity-40" disabled={seat.chain !== "hedera" || !w.evm || busy} title={seat.chain !== "hedera" ? "Switch to Person 3, Hedera testnet" : !w.evm ? "Connect a Hedera wallet first" : "Associate QVUSD"} onClick={() => void associate()}>
            Associate QVUSD
          </button>
          <button type="button" className="min-h-11 border border-ink bg-ink px-3 py-1 font-mono text-xs text-paper disabled:opacity-40" disabled={seat.chain !== "hedera" || !w.evm || busy} title={seat.chain !== "hedera" ? "Switch to Person 3, Hedera testnet" : !w.evm ? "Connect a Hedera wallet first" : "Swap 1 HBAR"} onClick={() => void swap()}>
            Swap 1 HBAR for {paper.qvusdPerHbar} QVUSD
          </button>
        </div>
        {note ? <p className="text-sm">{note}</p> : null}
        {hash ? (
          <p className="font-mono text-xs break-all">
            <a className="underline" href={`https://hashscan.io/testnet/transaction/${hash}`} target="_blank" rel="noreferrer">{hash}</a>
          </p>
        ) : null}
      </section>

      <section className="flex flex-col gap-2 text-sm leading-relaxed">
        <h2 className="font-serif text-2xl">What the QVUSD is for</h2>
        <p>
          Paid desk actions cost 1 QVUSD. The vault encrypts the file and puts the ciphertext in a .qvault you download. Open gives the original bytes back. The integrity receipt is separate: it signs a hash and does not hold the file.
        </p>
        <p>
          The other sidebar pages are labeled Demo. They show a mechanism on testnet. They are not separate businesses, and buying QVUSD
          does not make them one.
        </p>
        <p>
          A new wallet can still skip this swap. <Link className="underline" to="/start">Start</Link> asks the faucet for free test HBAR,
          10 QVUSD and 50 of service credit, once per address. Use this page when you already have HBAR and the faucet will not pay you again.
        </p>
        <p>
          <Link className="underline" to="/vault">Vault</Link>
          {" · "}
          <Link className="underline" to="/seal">Integrity receipt</Link>
          {" · "}
          <Link className="underline" to="/verify">Verify</Link>
        </p>
      </section>
    </main>
  );
}
