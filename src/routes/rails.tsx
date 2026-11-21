import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/rails")({
  head: () => ({ meta: [{ title: "Hedera testnet rail · indexed hashes only · Q-VITRN" }] }),
  component: HederaRailsPage,
});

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

function Hedera() {
  return (
    <section className="flex flex-col gap-3 border border-line p-4">
      <h2 className="font-serif text-2xl">Hedera testnet</h2>
      <p className="text-sm leading-relaxed">
        Testnet, not mainnet. The swap on this site sells QVITRN Micro USD, token 0.0.11345194, treasury 0.0.10015230.
      </p>
      <Row label="Product token" href="https://hashscan.io/testnet/token/0.0.11345194">
        0.0.11345194
      </Row>
      <Row label="Topic" href="https://hashscan.io/testnet/topic/0.0.11345042">
        0.0.11345042
      </Row>
      <Row label="Topic message (17 Nov 2026)" href="https://hashscan.io/testnet/transaction/0.0.10015230-1794889720-543946025">
        0.0.10015230@1794889720.543946025
      </Row>
      <p className="text-sm">
        Sequence 1250 on topic 0.0.11345042. Buy the product token with testnet HBAR on <Link className="underline" to="/swap">Get QVUSD</Link>. That swap is Hedera only.
      </p>
    </section>
  );
}

function HederaRailsPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10" data-page="rails">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Not mainnet</p>
        <h1 className="mt-2 font-serif text-4xl">Hedera testnet rail. Only hashes the mirror listed.</h1>
        <p className="mt-4 text-lg leading-relaxed">The public face runs on Hedera testnet. Seals and stamps write to topic 0.0.11345042, and the swap sells the test token 0.0.11345194. Check any of them on the public mirror.</p>
      </header>
      <Hedera />
    </main>
  );
}
