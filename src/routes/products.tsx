import { createFileRoute, Link } from "@tanstack/react-router";
import { PRODUCT_SECTIONS, PRODUCTS, START } from "@/components/site/site-map";
import { HubCard } from "@/components/site/hub-card";
import { useSeat } from "@/components/qvitrn/seat-bar";

export const Route = createFileRoute("/products")({
  head: () => ({ meta: [{ title: "Products · Q-VITRN" }] }),
  component: ProductsPage,
});

function ProductsPage() {
  const seat = useSeat();
  const midnight = seat.chain === "midnight";
  const hedera = seat.chain === "hedera";
  const shownPrice = (price: string) => {
    if (hedera || price === "Free" || price.startsWith("Free")) return price;
    return midnight ? "Cut here" : "Sepolia";
  };
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-10 px-4 py-10 sm:px-8" data-page="products">
      <header>
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Products · {PRODUCTS.length} tools</p>
        <h1 className="mt-2 font-serif text-4xl sm:text-5xl">Everything you need to lock, seal and prove a file.</h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed">
          {midnight
            ? "On this seat, Vault, Seal, and Verify cut an epoch in the browser. No wallet is required for that cut. A Preview transfer is optional and does not verify the signatures. Open "
            : hedera
              ? "Start with the Vault to keep a file private, Seal files to prove it never changed, and Verify to check any seal for free. Every paid Hedera action costs 1 QVUSD of test credit, and a brand-new wallet gets that credit on "
              : "On this seat the desk account submits on Starknet Sepolia. The post-quantum signature stays in this browser. Open "}
          <Link to="/start" className="underline">Start</Link>
          {midnight ? " and press Run, or open Seal and press Cut epoch." : hedera ? "." : " and press Run."}
        </p>
        <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          <li className="border border-line px-3 py-2"><strong>What this page does.</strong> It groups the tools by the job: lock a file, prove bytes, or stamp text.</li>
          <li className="border border-line px-3 py-2"><strong>What you need.</strong> {midnight ? "Nothing to cut an epoch. A Preview wallet only if you later ask for a transfer." : hedera ? "A Hedera wallet and one free setup before a paid action." : "Nothing in a browser wallet. The desk account submits."}</li>
          <li className="border border-line px-3 py-2"><strong>What you get.</strong> {midnight ? "A public epoch file you can download. An explorer link only after a transfer is indexed." : hedera ? "A testnet receipt link after a paid action lands." : "A Voyager link after Sepolia lists the transaction."}</li>
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">
          {hedera ? START.map((s) => (
            <Link key={s.to} to={s.to} className="rounded-md border border-line px-3 py-2 font-mono text-xs no-underline">
              {s.name}: {s.price}
            </Link>
          )) : midnight ? (
            <>
              <Link to="/seal" className="rounded-md border border-ink px-3 py-2 font-mono text-xs no-underline">Cut a seal</Link>
              <Link to="/receipt" className="rounded-md border border-ink px-3 py-2 font-mono text-xs no-underline">Portable receipt</Link>
              <Link to="/membership" className="rounded-md border border-line px-3 py-2 font-mono text-xs no-underline">Allowlist desk</Link>
              <Link to="/verify" className="rounded-md border border-line px-3 py-2 font-mono text-xs no-underline">Check an epoch</Link>
            </>
          ) : (
            <Link to="/start" className="rounded-md border border-ink px-3 py-2 font-mono text-xs no-underline">Run on this seat</Link>
          )}
        </div>
      </header>

      {PRODUCT_SECTIONS.map((section) => (
        <section key={section.title} data-testid="product-section">
          <h2 className="font-serif text-3xl">{section.title}</h2>
          <p className="mt-1 max-w-2xl text-sm text-mist">{section.blurb}</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {section.items.map((item) => (
              <HubCard key={item.to} item={item} cta="Open" price={shownPrice(item.price)} />
            ))}
          </div>
        </section>
      ))}

      {hedera ? (
        <p className="rounded-md border border-line-dark px-3 py-2 font-mono text-xs text-mist" data-testid="fee-line">
          Three different things: QVUSD is test credit, not a dollar. HBAR is what Hedera charges an account for network fees. No commercial service fee is collected on testnet.
        </p>
      ) : null}

      {hedera ? (
      <>
      <h2 className="font-serif text-3xl">Proof it works</h2>
      <section className="rounded-lg border border-line-dark bg-panel p-5" data-testid="vault-receipt">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Paid store, testnet, 10 Nov 2026</p>
        <h2 className="mt-1 font-serif text-2xl">One ciphertext is on Hedera</h2>
        <p className="mt-2 text-sm leading-relaxed">
          A 123-byte clause was sealed in the browser path (same vault@2 code). The package is 32,307 bytes, including an ML-DSA-65 signature of 3,309 bytes and an SLH-DSA-SHA2-128s signature of 7,856 bytes. Account 0.0.11396212 paid 1 HBAR to the operator. The desk wrote the ciphertext to file 0.0.11396236, cleared the file key, and anchored topic 0.0.11345042 sequence 899. The file was read back and opened to the same sentence. The plaintext was not in the payment or the topic note.
        </p>
        <ul className="mt-3 flex flex-col gap-1 font-mono text-xs">
          <li>
            File{" "}
            <a className="underline" href="https://hashscan.io/testnet/file/0.0.11396236">
              0.0.11396236
            </a>{" "}
            · key cleared
          </li>
          <li>
            Payment{" "}
            <a className="underline" href="https://hashscan.io/testnet/transaction/0.0.11396212-1794318978-049200396">
              0.0.11396212@1794318978.049200396
            </a>{" "}
            · 1 HBAR
          </li>
          <li>
            Anchor{" "}
            <a className="underline" href="https://hashscan.io/testnet/transaction/0.0.10015230-1794319260-785093019">
              topic 899
            </a>
          </li>
        </ul>
        <p className="mt-3 text-sm text-muted">
          Set up still sends 0.5 HBAR. This copy costs 1 HBAR plus a fee, so a wallet that only has the starter balance cannot pay it. The .qvault on disk does not need that payment. A second copy, 11 Nov 2026, is file{" "}
          <a className="underline" href="https://hashscan.io/testnet/file/0.0.11409903">0.0.11409903</a>
          , payment{" "}
          <a className="underline" href="https://hashscan.io/testnet/transaction/0.0.7314364@1794396411.429047712">0.0.7314364@1794396411.429047712</a>
          , topic{" "}
          <a className="underline" href="https://hashscan.io/testnet/topic/0.0.11345042/message/920">920</a>
          . The diligence note is <a className="underline" href="/guide/LAUNCH-AUDIT.md">LAUNCH-AUDIT.md</a>.
        </p>
      </section>
      </>
      ) : midnight ? (
        <section className="border border-line p-5" data-testid="seat-use">
          <h2 className="font-serif text-3xl">Use this seat without a wallet</h2>
          <ol className="mt-3 flex flex-col gap-2 text-sm">
            <li>1. Open Seal and press Cut epoch. Download the public JSON.</li>
            <li>2. Open Verify and paste that file. Both signature families and the hash chain are checked in this browser.</li>
            <li>3. Open Membership. Enroll the roll, prove once, and give your checker the verifier pack. Preview has not checked that proof.</li>
          </ol>
        </section>
      ) : (
        <section className="border border-line p-5" data-testid="seat-use">
          <h2 className="font-serif text-3xl">The desk account submits</h2>
          <p className="mt-2 text-sm">Open Start and press Run. This seat does not ask for a browser wallet. Success is a transaction link after Sepolia lists it. The post-quantum signature stays in this browser. Nothing here is mainnet.</p>
        </section>
      )}

      <section className="rounded-lg border border-line-dark bg-panel p-5">
        <h2 className="font-serif text-2xl">What is protected, and what is not</h2>
        <ul className="mt-4 flex flex-col gap-2 text-sm leading-relaxed">
          <li>Without the vault key, the ciphertext does not open. AES-256-GCM, ML-KEM-768 and X25519 are both required for vault@2. Breaking only one wrap does not yield the file key.</li>
          <li>ML-DSA-65 and SLH-DSA-SHA2-128s both sign the package. One is lattice (FIPS 204). One is hash-based (FIPS 205).</li>
          <li>The host and the ledger can be taken, banned, or fully read. They still do not have the secret, so they cannot open the file.</li>
          <li>That is not a claim that every future attack is impossible, or that a government with the key can do nothing. Lose the key and nobody can open the file, including us.</li>
          {hedera ? <li>The Hedera account that pays the 1 HBAR is still a classical key. The sealed content is not.</li> : null}
          <li>An optional public statement can be anchored after a seal. The topic stores hashes of the package, the plaintext, and the signatures. It does not store the key, the file, or a homomorphic evaluation key. A classical SNARK is not used. The signature bytes are a separate .qpredicate file, not the signatures inside the .qvault. <a className="underline" href="/tools/check-predicate.mjs">check-predicate.mjs</a> re-checks the topic without this website.</li>
          <li>
            The code review of the vault and the payment matcher is an author review, not an independent audit.{" "}
            <a className="underline" href="/guide/AUTHOR-REVIEW.md">AUTHOR-REVIEW.md</a>. Until an outside review exists, this is not audited.
          </li>
        </ul>
      </section>

      <p className="text-sm">
        Want to see every mechanism behind these products? <Link to="/demos" className="underline">Open all demos</Link>.
      </p>
    </main>
  );
}
