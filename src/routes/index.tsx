import { createFileRoute, Link } from "@tanstack/react-router";
import { Desk } from "@/components/qvitrn/desk";
import { getDesk } from "@/lib/qvitrn/fns";
import { QuickRun } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/")({
  loader: () => getDesk(),
  component: Home,
});

const steps = [
  ["1", "Keep the original", "Your original stays in your hands. You pick the copy that gets sealed."],
  ["2", "Lock it post-quantum", "AES-256-GCM locks the bytes, ML-KEM-768 (FIPS 203) wraps the key, and ML-DSA-65 (FIPS 204) signs the package. Done in seconds."],
  ["3", "Grab a public receipt", "A fingerprint lands on Hedera testnet, ordered and timestamped. Your plaintext is never published."],
  ["4", "Open the exact bytes, any time", "Your vault key brings back the exact same bytes. Without it, the ciphertext stays shut."],
] as const;

const audiences = [
  ["Archives and records", "Show a collection is byte-for-byte what you received, with a check anyone can rerun from the public ledger."],
  ["Legal and evidence", "Pin a file set to a moment in time. Hand over a receipt the other side checks themselves, with no need to trust you or us."],
  ["AI-agent safety", "Park risky agent changes until a named human approves the exact digest. Change one byte and the approval is void. Try it in Action Guard."],
] as const;

function Home() {
  const initial = Route.useLoaderData();
  return (
    <>
      <div className="mx-auto w-full max-w-3xl px-4 pt-6">
        <section className="flex flex-col gap-3 border-2 border-ink p-4" data-testid="home-product">
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Post-quantum file sealing · live on Hedera testnet</p>
          <h2 className="font-serif text-3xl">Seal it in seconds. Prove it's untouched, any time, from the public ledger.</h2>
          <p className="text-base">
            Every byte of every file gets an ML-DSA-65 (NIST FIPS 204) seal, and anyone can check it against the public Hedera mirror, even with this site offline. Q-Vault locks the file itself with post-quantum keys, and the integrity receipt shows it was never changed.
          </p>
          <ul className="grid gap-2 text-sm sm:grid-cols-4" data-testid="home-proof">
            <li className="border border-line px-3 py-2"><strong className="font-serif text-lg">4,096 files</strong><br />in one batch, 26.8 s</li>
            <li className="border border-line px-3 py-2"><strong className="font-serif text-lg">~4.3 s</strong><br />Seal to receipt, 5 files</li>
            <li className="border border-line px-3 py-2"><strong className="font-serif text-lg">~$0.009</strong><br />per seal at Hedera's published fees (our estimate)</li>
            <li className="border border-line px-3 py-2"><strong className="font-serif text-lg">Site down?</strong><br />verify.mjs still passes</li>
          </ul>
          <p className="text-xs text-muted">
            Where we are: Hedera testnet, no audit yet, no named users yet, and pilot slots open. Testnet credit is not a dollar. The Hedera key that pays fees is still classical (ECDSA).
          </p>
          <div className="flex flex-wrap gap-2">
            <Link className="border border-ink bg-ink px-4 py-2 font-mono text-sm text-paper" to="/vault">
              Seal a file in the vault
            </Link>
            <Link className="border border-ink px-4 py-2 font-mono text-sm" to="/verify">
              Verify a receipt (free)
            </Link>
            <Link className="border border-line px-4 py-2 font-mono text-sm" to="/seal">
              Seal up to 4,096 files
            </Link>
            <Link className="border border-line px-4 py-2 font-mono text-sm" to="/recovery">
              Try the category-5 lab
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
          <div className="grid gap-2 sm:grid-cols-3" data-testid="home-audiences">
            {audiences.map(([title, body]) => (
              <div key={title} className="border border-ink px-3 py-3">
                <p className="font-serif text-lg">{title}</p>
                <p className="mt-1 text-sm">{body}</p>
              </div>
            ))}
          </div>
        </section>
        <QuickRun ids={["desk"]} title="See it work: run the desk circuit with your own wallet" />
      </div>
      <Desk initial={initial} />
    </>
  );
}
