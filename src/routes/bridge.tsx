import { createFileRoute, Link } from "@tanstack/react-router";
import { PqBridgeForm } from "@/components/qvitrn/pq-bridge-form";

export const Route = createFileRoute("/bridge")({
  head: () => ({ meta: [{ title: "Cross-rail intent seal · testnet · Q-VITRN" }] }),
  component: BridgePage,
});

function BridgePage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10" data-page="bridge">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Not mainnet · nothing moves</p>
        <h1 className="mt-2 font-serif text-4xl">One intent, signed in your browser.</h1>
        <p className="mt-4 text-lg leading-relaxed">
          This page signs a cross-rail intent (source, destination, amount) between Hedera testnet and Midnight Preview with a fresh ML-DSA-65 key in your browser, and the server rechecks it.
          It is not a bridge: no rail is written, no unit moves, and the two test units never become one asset. Starknet Sepolia is not part of this page. Each seat anchors on its own pages.{" "}
          <Link className="underline" to="/rails">Back to the rail page.</Link>
        </p>
      </header>
      <PqBridgeForm />
    </main>
  );
}
