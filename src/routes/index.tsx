import { createFileRoute, Link } from "@tanstack/react-router";
import { Desk } from "@/components/qvitrn/desk";
import { getDesk } from "@/lib/qvitrn/fns";
import { QuickRun } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/")({
  loader: () => getDesk(),
  component: Home,
});

function Home() {
  const initial = Route.useLoaderData();
  return (
    <>
      <div className="mx-auto w-full max-w-3xl px-4 pt-6">
        <section className="flex flex-col gap-2 border-2 border-ink p-4" data-testid="home-product">
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Start here</p>
          <h2 className="font-serif text-3xl">Put a file in a vault. Open it later.</h2>
          <p className="text-sm">
            The vault encrypts the file with AES-256-GCM, wraps the key with ML-KEM-768, and signs the package with ML-DSA-65. The download contains the
            ciphertext. Opening it returns the original bytes. The page next to it, the integrity receipt, only stores a hash. That hash is not the file.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link className="border border-ink bg-ink px-4 py-2 font-mono text-sm text-paper" to="/start">
              Public onboarding
            </Link>
            <Link className="border border-ink bg-ink px-4 py-2 font-mono text-sm text-paper" to="/vault">
              Open the vault
            </Link>
            <Link className="border border-ink px-4 py-2 font-mono text-sm" to="/swap">
              Get QVUSD
            </Link>
            <Link className="border border-ink px-4 py-2 font-mono text-sm" to="/seal">
              Integrity receipt
            </Link>
            <Link className="border border-line px-4 py-2 font-mono text-sm" to="/verify">
              Verify a receipt
            </Link>
            <Link className="border border-line px-4 py-2 font-mono text-sm" to="/products">
              Products
            </Link>
            <Link className="border border-line px-4 py-2 font-mono text-sm" to="/action-guard">
              Action Guard test
            </Link>
          </div>
          <p className="font-mono text-xs text-muted">
            Public onboarding is a new testnet wallet, one faucet credit, then a service. Testnet credit is not a dollar. The desk below is the same mechanism.
          </p>
        </section>
        <QuickRun ids={["desk"]} title="Run the desk circuit with your wallet" />
      </div>
      <Desk initial={initial} />
    </>
  );
}
