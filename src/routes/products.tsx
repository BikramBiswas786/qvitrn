import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/products")({ component: ProductsPage });

const lines = [
  {
    id: "vault",
    name: "Q-Vault",
    tag: "Full-file post-quantum seal",
    buyer: "Individuals, enterprises, legal teams, governments needing long-term confidential storage",
    uniqueness: "Self-contained .qvault: AES-256-GCM ciphertext + hybrid key wrap (ML-KEM-768 + X25519) + dual signature (ML-DSA-65 + SLH-DSA). Secrets never leave the browser. Opens offline forever, even if Hedera, Vercel, or any host is banned or compromised.",
    resistance: "Without the key, lattice hardness plus the client-side secret keep the file closed even if the host and the ledger are fully read. That is not a claim that a party who has the key can do nothing. The paying account is still classical.",
    price: "Free to seal and open locally. Optional on-chain mirror (1 HBAR testnet) for public timestamp. Mainnet later at network cost + small fee.",
    routes: [{ to: "/vault", label: "Open Vault" }],
  },
  {
    id: "integrity",
    name: "Integrity Receipts",
    tag: "Document & batch sealing + verification",
    buyer: "Compliance, audit, legal, supply-chain, notaries",
    uniqueness: "Hash-only receipts for public proof + full .qvault for the private original. Mirror-only verification — no trust in our API. Batch seals for many files at once.",
    resistance: "Same hybrid PQ. Public log gives order and hard-to-erase history; the file itself never depends on the chain.",
    price: "Stamp ~$0.01. Batch priced by size. Check & verify free.",
    routes: [
      { to: "/seal", label: "Integrity receipt" },
      { to: "/stamp", label: "Stamp" },
      { to: "/batch", label: "Batch" },
      { to: "/check", label: "Check" },
      { to: "/verify", label: "Verify" },
    ],
  },
  {
    id: "custody",
    name: "PQ Custody & Escrow",
    tag: "Multi-party, threshold, time-locked",
    buyer: "Asset managers, M&A, multi-sig deals, inheritance, regulated custody",
    uniqueness: "Threshold ML-DSA, hybrid, time-locks, and guarded exits. Files locked inside .qvault so the deal documents stay safe even if the chain is pressured. Not single-blockchain.",
    resistance: "The approval is a lattice signature checked before release. The deal file, if sealed, still needs the vault key. A quantum computer does not produce that key. It can, once one exists at the relevant size, forge the classical Hedera account that pays fees.",
    price: "Service fee on successful release or timed exit. Testnet demos free with QVUSD.",
    routes: [
      { to: "/custody", label: "Custody" },
      { to: "/escrow", label: "Escrow" },
      { to: "/tescrow", label: "Tescrow" },
      { to: "/tthreshold", label: "Threshold" },
      { to: "/guard", label: "Guard" },
      { to: "/migrate", label: "Migrate" },
    ],
  },
  {
    id: "attest",
    name: "Cross-Chain Attestation & Fraud",
    tag: "PQ proofs for external chains",
    buyer: "Bridge operators, oracles, multi-chain protocols, auditors",
    uniqueness: "Optimistic fraud challenges and honest header attestations signed with ML-DSA. Works across Ethereum Sepolia, Bitcoin testnet, etc. Independent of any single chain.",
    resistance: "The signature is ML-DSA-65, a NIST lattice scheme sized against known quantum attacks on ECDSA. That is an estimate, not a proof that every future attack fails. Challenges are public and mirror-verifiable. The paying account is still classical.",
    price: "Bond in QVUSD or HBAR. Honest attest free to check.",
    routes: [
      { to: "/attest", label: "Attest" },
      { to: "/bridge-fraud", label: "Bridge fraud" },
      { to: "/relay", label: "Relay" },
    ],
  },
  {
    id: "jobs",
    name: "Job & Computation Marketplace",
    tag: "Paid PQ job submission",
    buyer: "Research labs, enterprises needing verifiable computation results",
    uniqueness: "Submit jobs with lattice agreement, get public ordered receipts. Results can be sealed in .qvault for privacy.",
    resistance: "Agreement is PQ; result integrity is hash + signature. Chain is optional mirror.",
    price: "You set the gross (cap applies). 150 bp fee on success.",
    routes: [
      { to: "/job", label: "Job" },
      { to: "/jobbatch", label: "Job batch" },
      { to: "/build", label: "Caller API" },
    ],
  },
  {
    id: "economic",
    name: "Economic Primitives",
    tag: "Auctions, ladders, royalties, offers",
    buyer: "Marketplaces, IP holders, DeFi protocols wanting PQ settlement",
    uniqueness: "Bids, royalty gates, and offers signed with ML-DSA. Settlement can move value on Hedera while the agreement stays quantum-safe.",
    resistance: "Signature scheme is lattice; economic logic is simple and auditable.",
    price: "Small fee on successful settlement.",
    routes: [
      { to: "/auction2", label: "Auction" },
      { to: "/ladder", label: "Ladder" },
      { to: "/royalty-gate", label: "Royalty gate" },
      { to: "/offer", label: "Offer" },
    ],
  },
] as const;

function ProductsPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-10 px-4 py-10 sm:px-8">
      <div>
        <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
          Back to the desk
        </Link>
        <h1 className="mt-2 font-serif text-5xl">Products</h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed text-muted">
          Six product lines. The sealed file is the record that matters. A chain is an optional public copy of ciphertext or a hash. The key that opens a vault never goes to a server.
        </p>
      </div>

      <section className="border border-ink bg-paper p-6" data-testid="vault-receipt">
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

      <section className="border border-ink bg-paper p-6">
        <h2 className="font-serif text-2xl">What is actually protected</h2>
        <ul className="mt-4 flex flex-col gap-2 text-sm leading-relaxed">
          <li>Without the vault key, the ciphertext does not open. AES-256-GCM, ML-KEM-768 and X25519 are both required for vault@2. Breaking only one wrap does not yield the file key.</li>
          <li>ML-DSA-65 and SLH-DSA-SHA2-128s both sign the package. One is lattice (FIPS 204). One is hash-based (FIPS 205).</li>
          <li>The host and the ledger can be taken, banned, or fully read. They still do not have the secret, so they cannot open the file.</li>
          <li>That is not a claim that every future attack is impossible, or that a government with the key can do nothing. Lose the key and nobody can open the file, including us.</li>
          <li>The Hedera account that pays the 1 HBAR is still a classical key. The sealed content is not.</li>
        </ul>
      </section>

      <div className="flex flex-col gap-8">
        {lines.map((line) => (
          <article key={line.id} className="ruled bg-paper p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-serif text-3xl">{line.name}</h2>
              <span className="font-mono text-xs tracking-widest text-muted uppercase">{line.tag}</span>
            </div>
            <p className="mt-2 text-sm text-muted">
              <strong>Buyer:</strong> {line.buyer}
            </p>
            <p className="mt-2 text-base leading-relaxed">{line.uniqueness}</p>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              <strong>Resistance:</strong> {line.resistance}
            </p>
            <p className="mt-2 font-mono text-sm">{line.price}</p>
            <div className="mt-4 flex flex-wrap gap-3">
              {line.routes.map((r) => (
                <Link
                  key={r.to}
                  to={r.to}
                  className="border border-ink px-3 py-1 font-mono text-xs hover:bg-ink hover:text-paper"
                >
                  {r.label}
                </Link>
              ))}
            </div>
          </article>
        ))}
      </div>

      <section className="border border-line p-6">
        <h2 className="font-serif text-2xl">What is still demo-grade</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          The remaining desk pages (Stages, Fault, Consume, Readiness, Cage, Witness, Starstream, Path, Timeline, Card,
          Why, Books) are specialized circuits and explanations. They stay available. They are not yet full products.
          Every product above can seal its documents or results into a .qvault.
        </p>
        <p className="mt-4 text-sm">
          Get QVUSD: <Link to="/swap" className="underline">Swap HBAR → QVUSD</Link> on every product page.
        </p>
      </section>
    </main>
  );
}
