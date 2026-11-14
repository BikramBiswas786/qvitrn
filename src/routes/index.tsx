import { createFileRoute, Link } from "@tanstack/react-router";
import { Desk } from "@/components/qvitrn/desk";
import { getDesk } from "@/lib/qvitrn/fns";
import { QuickRun } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/")({
  loader: () => getDesk(),
  component: Home,
});

const steps = [
  ["1", "Keep the original", "The file stays offline. Only a non-sensitive copy is sealed."],
  ["2", "Wrap the key", "AES-256-GCM seals the bytes. ML-KEM-768 wraps the key. ML-DSA-65 signs the package."],
  ["3", "Leave a receipt", "The integrity receipt is a hash on Hedera testnet. The file is not on the topic."],
  ["4", "Open the same bytes", "The vault key opens the copy later. Without that key, the ciphertext does not open."],
] as const;

function Home() {
  const initial = Route.useLoaderData();
  return (
    <>
      <div className="mx-auto w-full max-w-3xl px-4 pt-6">
        <section className="flex flex-col gap-3 border-2 border-ink p-4" data-testid="home-product">
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Legal and forensics</p>
          <h2 className="font-serif text-3xl">A sealed file that still opens to the same bytes</h2>
          <p className="text-sm">
            Q-Vault is the product. A desk seals a copy now, and the same copy opens later. No audit. No named user. Testnet credit is not a dollar. The paying Hedera key is still classical.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link className="border border-ink bg-ink px-4 py-2 font-mono text-sm text-paper" to="/vault">
              Open the vault
            </Link>
            <Link className="border border-ink px-4 py-2 font-mono text-sm" to="/verify">
              Verify a receipt
            </Link>
            <Link className="border border-line px-4 py-2 font-mono text-sm" to="/seal">
              Integrity receipt
            </Link>
            <Link className="border border-line px-4 py-2 font-mono text-sm" to="/recovery">
              Category-5 desks
            </Link>
          </div>
          <ol className="grid gap-2 sm:grid-cols-2">
            {steps.map(([n, title, body]) => (
              <li key={n} className="border border-line px-3 py-3">
                <p className="font-mono text-xs text-muted">{n}</p>
                <p className="font-serif text-xl">{title}</p>
                <p className="mt-1 text-sm">{body}</p>
              </li>
            ))}
          </ol>
        </section>
        <QuickRun ids={["desk"]} title="Run the desk circuit with your wallet" />
      </div>
      <Desk initial={initial} />
    </>
  );
}
