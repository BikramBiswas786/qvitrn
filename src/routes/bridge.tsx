import { createFileRoute, Link } from "@tanstack/react-router";
import { PqBridgeForm } from "@/components/qvitrn/pq-bridge-form";

export const Route = createFileRoute("/bridge")({
  head: () => ({ meta: [{ title: "Post-quantum bridge · testnet · Q-VITRN" }] }),
  component: BridgePage,
});

function BridgePage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10" data-page="bridge">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Not mainnet</p>
        <h1 className="mt-2 font-serif text-4xl">Three equal rails. One sealed intent.</h1>
        <p className="mt-4 text-lg leading-relaxed">
          Midnight Preview, Starknet Sepolia, and Hedera testnet can each record the same digest. They do not become the same asset.
          This is an application-level seal, not a trustless bridge and not an atomic settlement. A failed leg is not rolled back.
          Some rail writes are submitted by the desk account, not by the wallet in your browser. <Link className="underline" to="/rails">Back to the three rails.</Link>
        </p>
        <ul className="grid gap-2 text-sm sm:grid-cols-3">
          <li className="border border-line px-3 py-2"><strong>What this page does.</strong> It seals one intent and can ask each testnet to record that digest.</li>
          <li className="border border-line px-3 py-2"><strong>What you need.</strong> Nothing for a dry run. A live move uses the desk accounts configured for the three rails.</li>
          <li className="border border-line px-3 py-2"><strong>What you get.</strong> A per-rail result. Success on one rail is not success on the others.</li>
        </ul>
      </header>
      <PqBridgeForm />
    </main>
  );
}
