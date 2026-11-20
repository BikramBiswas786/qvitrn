import { RailAnchor } from "@/components/qvitrn/rail-anchor";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { DEMO_SECTIONS, DEMOS, FEATURED } from "@/components/site/site-map";
import { HubCard } from "@/components/site/hub-card";
import { readSeat, SEATS, type Seat } from "@/lib/rail/client";

export const Route = createFileRoute("/demos")({
  head: () => ({ meta: [{ title: "All demos · Q-VITRN" }] }),
  component: DemosPage,
});

function DemosPage() {
  const [seat, setSeat] = useState<Seat>(SEATS[0]);
  useEffect(() => {
    const sync = () => setSeat(readSeat());
    sync();
    window.addEventListener("qvitrn-seat", sync);
    return () => window.removeEventListener("qvitrn-seat", sync);
  }, []);
  const hedera = seat.chain === "hedera";
  const network = seat.chain === "midnight" ? "Midnight Preview" : seat.chain === "starknet" ? "Starknet Sepolia" : "Hedera testnet";
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-10 px-4 py-10 sm:px-8" data-page="demos">
      <header>
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Demos · {DEMOS.length} · {seat.name}</p>
        <h1 className="mt-2 font-serif text-4xl sm:text-5xl">
          {hedera ? "See every mechanism work, live, with your own wallet." : seat.chain === "midnight" ? "Pick a mechanism. Preview seals it in this browser." : `Every demo anchors on ${network}.`}
        </h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed">
          {hedera
            ? "Person 3 is Hedera testnet. Each demo below is a Hedera testnet walkthrough. Press Anchor 24 demos to also write one receipt on the topic."
            : seat.chain === "midnight"
              ? "Opening a demo cuts an epoch on that page, in this browser. A wallet is not required for the cut. A Preview transfer is optional and does not verify the signatures."
              : `${seat.name} selected ${network}. The desk can anchor on that chain. Nothing here is mainnet.`}
        </p>
        {hedera ? (
          <ol className="mt-4 grid gap-2 text-sm sm:grid-cols-3" data-testid="demos-how">
            <li className="rounded-md border border-line-dark px-3 py-2">
              <strong className="font-mono text-copper">1</strong> Open <Link to="/start" className="underline">Start</Link> and connect a wallet. No MetaMask? Use the browser wallet.
            </li>
            <li className="rounded-md border border-line-dark px-3 py-2">
              <strong className="font-mono text-copper">2</strong> Press Set up once. The faucet sends free test HBAR and 50 QVUSD of credit.
            </li>
            <li className="rounded-md border border-line-dark px-3 py-2">
              <strong className="font-mono text-copper">3</strong> Open any demo and press Run. Paid runs cost 1 QVUSD of test credit, refunded if the service refuses.
            </li>
          </ol>
        ) : seat.chain === "midnight" ? (
          <ol className="mt-4 grid gap-2 text-sm sm:grid-cols-3" data-testid="demos-how">
            <li className="rounded-md border border-line-dark px-3 py-2"><strong className="font-mono text-copper">1</strong> No wallet is required to open a demo. The epoch is cut in this browser.</li>
            <li className="rounded-md border border-line-dark px-3 py-2"><strong className="font-mono text-copper">2</strong> Open one demo. The page tells you the epoch is local. Download the public seal if the cut succeeds.</li>
            <li className="rounded-md border border-line-dark px-3 py-2"><strong className="font-mono text-copper">3</strong> Action Guard and Recovery Lab are separate. They are not another copy of this epoch screen.</li>
          </ol>
        ) : (
          <p className="mt-3 text-sm text-mist">The desk account submits on Starknet Sepolia. A browser wallet is not required. Open Start and press Run. Nothing here is mainnet.</p>
        )}
      </header>
      <RailAnchor kind="demos" label={seat.chain === "midnight" ? `${DEMOS.length} demos` : "24 demos"} />


      <section className="rounded-xl border border-[#9a3412] bg-panel p-4" data-testid="demos-featured">
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Main attractions · no wallet needed</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {FEATURED.map((f) => (
            <Link key={f.to} to={f.to} className="rounded-lg border border-line-dark p-3 no-underline hover:border-[#e85d04]">
              <p className="font-serif text-2xl text-[#ffb072]">{f.name} →</p>
              <p className="mt-1 text-sm text-foam">{f.pitch}</p>
            </Link>
          ))}
        </div>
      </section>

      {DEMO_SECTIONS.map((section) => (
        <section key={section.title} data-testid="demo-section">
          <h2 className="font-serif text-3xl">{section.title}</h2>
          <p className="mt-1 max-w-2xl text-sm text-mist">{section.blurb}</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {section.items.map((item) => (
              <HubCard key={item.to} item={item} price={hedera || item.price === "Free" || item.price.startsWith("Free") ? item.price : seat.chain === "midnight" ? "Cut here" : "Sepolia"} />
            ))}
          </div>
        </section>
      ))}

      <p className="rounded-md border border-line-dark px-3 py-2 font-mono text-xs text-mist" data-testid="demos-chain-note">
        {hedera
          ? "Person 3. Demos run on Hedera testnet with test credit and desk test keys. They show how a mechanism works. They are not separate products, and none of them moves real money."
          : seat.chain === "midnight"
            ? `Person 1. ${DEMOS.length} demos stay on this page. Each one can still cut an epoch in the browser. The anchor is a 1-unit tNIGHT self-transfer. It does not carry the statement. Wallet relay, payment ladder, price quote, royalty gate, escrow, and header attest do not move a token on this seat.`
            : `${seat.name}. Each Run on Start is one ${network} transaction. The cards below still describe the Hedera mechanism. The anchor button on this page is the chain action. Not mainnet. Not real money.`}
      </p>
    </main>
  );
}
