import { RailAnchor } from "@/components/qvitrn/rail-anchor";
import { MidnightProduct } from "@/components/qvitrn/midnight-product";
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
  if (seat.chain === "midnight") return <MidnightProduct kind="demos" />;
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-10 px-4 py-10 sm:px-8" data-page="demos">
      <header>
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Demos · {DEMOS.length} · {seat.name}</p>
        <h1 className="mt-2 font-serif text-4xl sm:text-5xl">
          {hedera ? "See every mechanism work, live, with your own wallet." : `Every demo anchors on ${network}.`}
        </h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed">
          {hedera
            ? "Person 3 is Hedera testnet. Each demo below is a Hedera testnet walkthrough. Press Anchor 24 demos to also write one receipt on the topic."
            : `${seat.name} selected ${network}. Press the button below and this page anchors on that chain. The Hedera steps further down are only for Person 3. Nothing here is mainnet.`}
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
        ) : (
          <p className="mt-3 text-sm text-mist">Switch the bar to Hedera testnet if you want the faucet and the 1 QVUSD credit path.</p>
        )}
      </header>
      <RailAnchor kind="demos" label="24 demos" />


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
              <HubCard key={item.to} item={item} />
            ))}
          </div>
        </section>
      ))}

      <p className="rounded-md border border-line-dark px-3 py-2 font-mono text-xs text-mist" data-testid="demos-chain-note">
        {hedera
          ? "Person 3. Demos run on Hedera testnet with test credit and desk test keys. They show how a mechanism works. They are not separate products, and none of them moves real money."
          : `${seat.name}. Each Run on Start is one ${network} transaction. The cards below still describe the Hedera mechanism. The anchor button on this page is the chain action. Not mainnet. Not real money.`}
      </p>
    </main>
  );
}
