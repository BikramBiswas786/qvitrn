import { createFileRoute, Link } from "@tanstack/react-router";
import { PqBridgeForm } from "@/components/qvitrn/pq-bridge-form";

export const Route = createFileRoute("/bridge")({
  head: () => ({ meta: [{ title: "Post-quantum bridge · testnet · Q-VITRN" }] }),
  component: BridgePage,
});

function BridgePage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Not mainnet</p>
        <h1 className="mt-2 font-serif text-4xl">Three equal rails. One sealed intent.</h1>
        <p className="mt-4 text-lg leading-relaxed">
          Midnight Preview, Starknet Sepolia, and Hedera testnet each record the same digest. They do not become the same asset.
          The desk account signs the chain writes. Your browser can read the ML-DSA-65 seal. <Link className="underline" to="/rails">Back to the three rails.</Link>
        </p>
      </header>
      <PqBridgeForm />
    </main>
  );
}
