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
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Not mainnet</p>
        <h1 className="mt-2 font-serif text-4xl">Three rails. Only hashes the chains listed.</h1>
        <p className="mt-4 text-lg leading-relaxed">
          Person 1 is Midnight Preview. Person 2 is Starknet Sepolia. Person 3 is Hedera testnet. The choice stays in this browser.
          The bar above chooses the chain for swap, seal, vault, the demo set, Action Guard, and Recovery. There is no bridge and no Midnight mainnet deployment.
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
        There is no Compact QVUSD on this address. The two hashes below are in the Preview indexer, on the chain that is live after the November 2026 reset.
      </p>
      <p className="font-mono text-xs break-all">mn_addr_preview13grkh40pnfs2ngm8592p8t32kfra94rk64p5ph5ar7wewf03x2kqp8tmxz</p>
      <Row label="Block 140770" href="https://midnight-preview.subscan.io/extrinsic/0xf022d85a0156b14b85f37fc626261621e699d688ddede7561260bb2acb0dc2ba">
        f022d85a0156b14b85f37fc626261621e699d688ddede7561260bb2acb0dc2ba
      </Row>
      <p className="text-sm text-muted">Indexer: native unshielded value 5,000,000,000 spent and created on the same address, plus a DUST ledger event.</p>
      <Row label="Block 140822" href="https://midnight-preview.subscan.io/extrinsic/0x89eae63bb5128411293feff3fa5484df7342c44594c3cf4b302f471547784e93">
        89eae63bb5128411293feff3fa5484df7342c44594c3cf4b302f471547784e93
      </Row>
      <p className="text-sm text-muted">Indexer: same address spent 5,000,000,000 native units and received 1,000,000 plus 4,999,000,000. A native self-transfer, not a QVUSD mint.</p>
      <Row label="Block 145619" href="https://midnight-preview.subscan.io/extrinsic/0x120181303de55d54db546bb84e5a6c68125e9525ea30bc856d47b91162dc6ff3">
        120181303de55d54db546bb84e5a6c68125e9525ea30bc856d47b91162dc6ff3
      </Row>
      <p className="text-sm text-muted">This is the extrinsic. The node returned identifier 00423ca0…, which is not the hash and will not open as an extrinsic.</p>
    </section>
  );
}

function Starknet() {
  return (
    <section className="flex flex-col gap-3 border border-line p-4">
      <h2 className="font-serif text-2xl">Starknet Sepolia</h2>
      <p className="text-sm leading-relaxed">
        Sepolia, not mainnet. The receipt for the token deploy returned execution SUCCEEDED and finality ACCEPTED_ON_L1.
        This contract is a separate QVUSD rail. It is not the Hedera token sold on the swap page.
      </p>
      <Row label="Account" href="https://sepolia.voyager.online/contract/0x00e57e84788fd40d5b49440010964d0452e06825eead73465bb763a2bff5b422">
        0x00e57e84788fd40d5b49440010964d0452e06825eead73465bb763a2bff5b422
      </Row>
      <Row label="QVUSD rail" href="https://sepolia.voyager.online/contract/0x033c092720406ce8e381932464219119ed90cc0bab7a307ee6af8bd3e11421da">
        0x033c092720406ce8e381932464219119ed90cc0bab7a307ee6af8bd3e11421da
      </Row>
      <Row label="Deploy" href="https://sepolia.voyager.online/tx/0x00994edef9db70b9ed6ecd8a77c96e6ecfd76914b5a4770c5a68e7711d2c0d18">
        0x00994edef9db70b9ed6ecd8a77c96e6ecfd76914b5a4770c5a68e7711d2c0d18
      </Row>
      <Row label="Swap transfer" href="https://sepolia.voyager.online/tx/0x02df56ace9582697771feec9b842e4b4ddd5059bf9717234cd87fc569713d36f">
        0x2df56ace9582697771feec9b842e4b4ddd5059bf9717234cd87fc569713d36f
      </Row>
      <p className="text-sm text-muted">RPC receipt: execution SUCCEEDED, finality ACCEPTED_ON_L2. 1 raw unit of the Sepolia QVUSD rail.</p>
    </section>
  );
}

function Hedera() {
  return (
    <section className="flex flex-col gap-3 border border-line p-4">
      <h2 className="font-serif text-2xl">Hedera testnet</h2>
      <p className="text-sm leading-relaxed">
        Testnet, not mainnet. The swap on this site sells QVITRN Micro USD, token 0.0.11345194, treasury 0.0.10015230.
        Token 0.0.11490750 is a different testnet token named QVUSD rail, treasury 0.0.11396212. Mirror supply was 1001 when this page was written. It is not what the swap contract sells.
      </p>
      <Row label="Product token" href="https://hashscan.io/testnet/token/0.0.11345194">
        0.0.11345194
      </Row>
      <Row label="Other rail token" href="https://hashscan.io/testnet/token/0.0.11490750">
        0.0.11490750
      </Row>
      <Row label="Topic" href="https://hashscan.io/testnet/topic/0.0.11345042">
        0.0.11345042
      </Row>
      <p className="text-sm">
        Buy the product token with testnet HBAR on <Link className="underline" to="/swap">Get QVUSD</Link>. That swap is Hedera only.
      </p>
    </section>
  );
}
