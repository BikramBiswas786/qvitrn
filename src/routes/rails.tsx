import { PqBridgeForm } from "@/components/qvitrn/pq-bridge-form";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

export const Route = createFileRoute("/rails")({
  head: () => ({ meta: [{ title: "Three rails · indexed hashes only · Q-VITRN" }] }),
  component: RailsPage,
});

type Seat = "midnight" | "starknet" | "hedera";

const SEATS: { id: Seat; person: string; network: string }[] = [
  { id: "midnight", person: "Person 1", network: "Midnight Preview" },
  { id: "starknet", person: "Person 2", network: "Starknet Sepolia" },
  { id: "hedera", person: "Person 3", network: "Hedera testnet" },
];

const REJECTED = "00e1d7278b808bd25d79b6a67862ab8a65a957a6fcb9d35e672ed25ea21dd04a9c";

function RailsPage() {
  const [seat, setSeat] = useState<Seat>("midnight");

  useEffect(() => {
    const stored = localStorage.getItem("qvitrn-rail-seat");
    if (stored === "midnight" || stored === "starknet" || stored === "hedera") setSeat(stored);
  }, []);

  function choose(next: Seat) {
    setSeat(next);
    localStorage.setItem("qvitrn-rail-seat", next);
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10" data-page="rails">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Not mainnet</p>
        <h1 className="mt-2 font-serif text-4xl">Three rails. Only hashes the chains listed.</h1>
        <p className="mt-4 text-lg leading-relaxed">
          Person 1 is Midnight Preview. Person 2 is Starknet Sepolia. Person 3 is Hedera testnet. The choice stays in this browser.
          The bar above chooses the chain for swap, seal, vault, the demo set, Action Guard, and Recovery. There is no Midnight mainnet deployment.
          The <Link className="underline" to="/bridge">post-quantum bridge</Link> seals one intent onto all three rails. It does not make the three test units the same asset.
        </p>
      </header>

      <section className="flex flex-col gap-3 border border-line p-4">
        <h2 className="font-serif text-2xl">This is not an extrinsic</h2>
        <p className="font-mono text-xs break-all">{REJECTED}</p>
        <p className="text-sm leading-relaxed">
          The Midnight Preview indexer rejects that value. It is not a 32-byte transaction hash, and Subscan does not list it.
          A wallet submit id is not an extrinsic. This site will not link it as one.
        </p>
      </section>

      <PqBridgeForm />

      <div className="flex flex-col gap-2">
        {SEATS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => choose(item.id)}
            className={`min-h-11 border px-3 py-2 text-left ${seat === item.id ? "border-ink bg-ink text-paper" : "border-line"}`}
          >
            <span className="font-serif text-lg">{item.person}</span>
            <span className="mt-0.5 block font-mono text-xs">{item.network}</span>
          </button>
        ))}
      </div>

      {seat === "midnight" ? <Midnight /> : null}
      {seat === "starknet" ? <Starknet /> : null}
      {seat === "hedera" ? <Hedera /> : null}
    </main>
  );
}

function Row({ label, href, children }: { label: string; href: string; children: string }) {
  return (
    <p className="text-sm leading-relaxed">
      <span className="font-mono text-xs text-muted uppercase">{label}. </span>
      <a className="break-all underline" href={href} target="_blank" rel="noreferrer">
        {children}
      </a>
    </p>
  );
}

function Midnight() {
  return (
    <section className="flex flex-col gap-3 border border-line p-4">
      <h2 className="font-serif text-2xl">Midnight Preview</h2>
      <p className="text-sm leading-relaxed">
        The public node answers <span className="font-mono">system_chain</span> with “Midnight Preview”. This is not mainnet.
        There is no Compact QVUSD on this address. The hashes below are in the Preview indexer.
      </p>
      <p className="font-mono text-xs break-all">mn_addr_preview13grkh40pnfs2ngm8592p8t32kfra94rk64p5ph5ar7wewf03x2kqp8tmxz</p>
      <Row label="Block 145619 (verified)" href="https://midnight-preview.subscan.io/extrinsic/0x120181303de55d54db546bb84e5a6c68125e9525ea30bc856d47b91162dc6ff3">
        120181303de55d54db546bb84e5a6c68125e9525ea30bc856d47b91162dc6ff3
      </Row>
      <p className="text-sm text-muted">Indexer confirmed. Native self-transfer. The node identifier 00423ca0… is not this hash.</p>
      <p className="text-sm">New native transfers, one per desk action, each listed by the Preview indexer. Not Compact QVUSD.</p>
      <Row label="Stamp 147708" href="https://midnight-preview.subscan.io/extrinsic/0xff753bee32afa17a09881e9737929c1406f8337834466f35ba547f33f449349b">ff753bee32afa17a09881e9737929c1406f8337834466f35ba547f33f449349b</Row>
      <Row label="Desk 147718" href="https://midnight-preview.subscan.io/extrinsic/0x787a912229b288c2b22c609e730757a672b764b5eebff36a5e9c9103ee6f064a">787a912229b288c2b22c609e730757a672b764b5eebff36a5e9c9103ee6f064a</Row>
      <Row label="Batch 147728" href="https://midnight-preview.subscan.io/extrinsic/0xe513b7cfe6fd365ecee21c0255e93c144a1d2f0ac7e6f2cd493f0bb583f868a4">e513b7cfe6fd365ecee21c0255e93c144a1d2f0ac7e6f2cd493f0bb583f868a4</Row>
      <Row label="Rollup 147740" href="https://midnight-preview.subscan.io/extrinsic/0x28514871469a9849530193d2b45c76aa48704b0f7e2e7355e89496741ca20542">28514871469a9849530193d2b45c76aa48704b0f7e2e7355e89496741ca20542</Row>
      <Row label="Job 147752" href="https://midnight-preview.subscan.io/extrinsic/0x574d96ff63dc3a20ba2ba01409423e6fe19e81e5a4ae593548c0741b7ee22905">574d96ff63dc3a20ba2ba01409423e6fe19e81e5a4ae593548c0741b7ee22905</Row>
      <Row label="Relay 147764" href="https://midnight-preview.subscan.io/extrinsic/0xb3e7d4216899830d169e904c0b4406a3ad9565ce5fb5eb8a81935023decaa0d6">b3e7d4216899830d169e904c0b4406a3ad9565ce5fb5eb8a81935023decaa0d6</Row>
      <Row label="Vault 147776" href="https://midnight-preview.subscan.io/extrinsic/0x8d67cbebfc809a2ec050e159ad875cf8574b6a971418474df08a3628757eae4e">8d67cbebfc809a2ec050e159ad875cf8574b6a971418474df08a3628757eae4e</Row>
      <Row label="24 demos 147788" href="https://midnight-preview.subscan.io/extrinsic/0x412b1cf8308e42744068b4c0f7800efb0767babc57422395d29c63b3417f8fab">412b1cf8308e42744068b4c0f7800efb0767babc57422395d29c63b3417f8fab</Row>
      <Row label="Action Guard 147800" href="https://midnight-preview.subscan.io/extrinsic/0x7dd8e8f9c31a7bcf19841b6134aaef0db5e82fbad928b81ffa6ec911773ac58c">7dd8e8f9c31a7bcf19841b6134aaef0db5e82fbad928b81ffa6ec911773ac58c</Row>
      <Row label="Recovery 147812" href="https://midnight-preview.subscan.io/extrinsic/0x805b149c931169cd74b902286ad5b5702c93442af7e7a7bdb71e5822207ce203">805b149c931169cd74b902286ad5b5702c93442af7e7a7bdb71e5822207ce203</Row>
      <Row label="Swap 147824" href="https://midnight-preview.subscan.io/extrinsic/0x77d9d2ff0c5916837543cc5058c3d2dd18e5198861493a2970fa535527ce1697">77d9d2ff0c5916837543cc5058c3d2dd18e5198861493a2970fa535527ce1697</Row>
    </section>
  );
}

function Starknet() {
  return (
    <section className="flex flex-col gap-3 border border-line p-4">
      <h2 className="font-serif text-2xl">Starknet Sepolia</h2>
      <p className="text-sm leading-relaxed">
        Sepolia, not mainnet. Live /api/rail just executed a new transfer. This contract is a separate QVUSD rail. It is not the Hedera token.
      </p>
      <Row label="Account" href="https://sepolia.voyager.online/contract/0x00e57e84788fd40d5b49440010964d0452e06825eead73465bb763a2bff5b422">
        0x00e57e84788fd40d5b49440010964d0452e06825eead73465bb763a2bff5b422
      </Row>
      <Row label="QVUSD rail" href="https://sepolia.voyager.online/contract/0x033c092720406ce8e381932464219119ed90cc0bab7a307ee6af8bd3e11421da">
        0x033c092720406ce8e381932464219119ed90cc0bab7a307ee6af8bd3e11421da
      </Row>
      <Row label="Previous swap" href="https://sepolia.voyager.online/tx/0x02df56ace9582697771feec9b842e4b4ddd5059bf9717234cd87fc569713d36f">
        0x2df56ace9582697771feec9b842e4b4ddd5059bf9717234cd87fc569713d36f
      </Row>
      <Row label="Live from /api/rail (17 Nov 2026)" href="https://sepolia.voyager.online/tx/0x44a915bd8c611e7ccf6b7329ee33e63c9a4ade2cd59492e2156894b15eb70f7">
        0x44a915bd8c611e7ccf6b7329ee33e63c9a4ade2cd59492e2156894b15eb70f7
      </Row>
      <p className="text-sm text-muted">RPC receipt: execution SUCCEEDED. 1 raw unit of the Sepolia QVUSD rail.</p>
    </section>
  );
}

function Hedera() {
  return (
    <section className="flex flex-col gap-3 border border-line p-4">
      <h2 className="font-serif text-2xl">Hedera testnet</h2>
      <p className="text-sm leading-relaxed">
        Testnet, not mainnet. The swap on this site sells QVITRN Micro USD, token 0.0.11345194, treasury 0.0.10015230.
        Live /api/rail just wrote a new topic message.
      </p>
      <Row label="Product token" href="https://hashscan.io/testnet/token/0.0.11345194">
        0.0.11345194
      </Row>
      <Row label="Topic" href="https://hashscan.io/testnet/topic/0.0.11345042">
        0.0.11345042
      </Row>
      <Row label="Live topic message (17 Nov 2026)" href="https://hashscan.io/testnet/transaction/0.0.10015230-1794889720-543946025">
        0.0.10015230@1794889720.543946025
      </Row>
      <p className="text-sm">
        Sequence 1250 on topic 0.0.11345042. Buy the product token with testnet HBAR on <Link className="underline" to="/swap">Get QVUSD</Link>. That swap is Hedera only.
      </p>
    </section>
  );
}
