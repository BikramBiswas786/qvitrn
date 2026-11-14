import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/products")({ component: ProductsPage });

const lines = [
  {
    id: "vault",
    name: "Q-Vault",
    tag: "Core product",
    buyer: "Legal teams, regulated industries, and anyone keeping a document for decades",
    uniqueness: "Your file is locked in your own browser before it goes anywhere: AES-256-GCM, ML-KEM-768 and X25519 together, ML-DSA-65 and SLH-DSA. The ciphertext is inside the .qvault you download. An optional Hedera file holds that ciphertext, not the key.",
    resistance: "Without the key, reading the host or the ledger does not open the file. That is not a claim that a party who has the key can do nothing, and not a claim that every future attack fails. The paying account is still classical.",
    price: "Local seal and open: 0. Optional ciphertext copy: 1 HBAR plus a network fee, so the account needs about 1.2 HBAR. Set up sends 0.5 HBAR. No dollar amount is collected.",
    routes: [{ to: "/vault", label: "Open Vault" }],
    modules: [] as string[],
  },
  {
    id: "integrity",
    name: "Lattice stamp and integrity receipt",
    tag: "Hash on a public topic",
    buyer: "Compliance, wills, contracts, IP",
    uniqueness: "Prove every byte of up to 4,096 files with one ML-DSA-65 signature on a public topic. Anyone can check it from the mirror, with no account on this desk, even with this website down. The original file can be sealed on the same page.",
    resistance: "This is a lattice receipt, in the same job as OpenTimestamps, not a classical notary. The receipt does not contain the file.",
    price: "1 QVUSD of test credit per stamp or batch. Check and verify: 0. No dollar amount is collected.",
    routes: [
      { to: "/seal", label: "Integrity receipt" },
      { to: "/stamp", label: "Stamp" },
      { to: "/batch", label: "Batch" },
      { to: "/check", label: "Check" },
      { to: "/verify", label: "Verify" },
    ],
    modules: ["Witness / full signature storage", "Consume", "Fault"],
  },
  {
    id: "custody",
    name: "Threshold and multi-party",
    tag: "Approvals, not a second chain",
    buyer: "Multi-party deals, custody, DAOs that want a lattice approval today",
    uniqueness: "Two different constructions. Escrow and threshold escrow collect k independent ML-DSA-65 signatures. /tthreshold is an academic proof of concept that emits one FIPS-204 signature from shares; the Quick run holds every share in one browser tab, and the desk only checks the finished signature. A dual ECDSA and ML-DSA binding, a guard that refuses a classical-only spend, and a payment ladder. The deal file is sealed beside the approval.",
    resistance: "The approval is a lattice signature. That is not a claim that the share split was enforced on separate devices. A large-scale quantum attacker does not produce the vault key. It can, once such hardware exists at the relevant size, forge the classical account that pays fees.",
    price: "1 QVUSD of test credit per policy or release on testnet. A per-policy price in dollars is not being collected.",
    routes: [
      { to: "/custody", label: "Custody" },
      { to: "/escrow", label: "Escrow" },
      { to: "/tescrow", label: "Threshold escrow" },
      { to: "/tthreshold", label: "Threshold" },
      { to: "/guard", label: "Guard" },
      { to: "/migrate", label: "Migrate" },
      { to: "/ladder", label: "Ladder" },
    ],
    modules: ["Custody pack"],
  },
  {
    id: "jobs",
    name: "AI job receipts",
    tag: "Prompt, model, output hash",
    buyer: "Labs and companies that need a paid record of a computation",
    uniqueness: "Prove exactly which prompt, model and output you produced: the receipt binds all three hashes and is lattice-signed. A batch folds many jobs into one Merkle root. The output file can be sealed beside the receipt.",
    resistance: "The chain sees the receipt. It does not see the output file unless you seal that file and choose a ciphertext copy.",
    price: "1 QVUSD of test credit per receipt or batch. No dollar amount is collected.",
    routes: [
      { to: "/job", label: "Job" },
      { to: "/jobbatch", label: "Job batch" },
      { to: "/rollup", label: "Rollup" },
      { to: "/build", label: "Caller API" },
    ],
    modules: [],
  },
] as const;

function ProductsPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-10 px-4 py-10 sm:px-8">
      <div>
        <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
          Back to the desk
        </Link>
        <h1 className="mt-2 font-serif text-5xl">Four products. One promise: your records stay provable.</h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed text-muted">
          Seal the file, prove every byte, approve with lattice signatures, and receipt every AI job. The other desks power these four as modules. The sealed file is the record that matters; a chain copy is optional and never includes the key. Live on Hedera testnet, open for pilot partners. No independent audit yet; mainnet is not deployed.
        </p>
        <p className="mt-4 border border-ink bg-paper px-3 py-2 font-mono text-xs" data-testid="fee-line">
          Three different things. Testnet QVUSD is credit, not a dollar. An HBAR network fee is what Hedera charges the account. No commercial service fee is collected. A figure near $0.01 is a sketch, not a price.
        </p>
      </div>

      <section className="border border-ink bg-paper p-6" data-testid="action-guard-card">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Separate desk · local synthetic</p>
        <h2 className="mt-1 font-serif text-2xl">Action Guard</h2>
        <p className="mt-2 text-sm leading-relaxed">
          A control desk for one agent-authored change. Policy is deterministic. Approvals bind to the exact patch digest. A one-byte change invalidates the grant. The provider on this page is a mock. It never writes to a live repository.
        </p>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          This is not one of the four products above. It has no customers, no independent audit, and no production access. It is not a valuation and not a claim of market size. Recovery on the page is a mock revert pull request.
        </p>
        <p className="mt-3">
          <Link className="border border-ink px-3 py-2 font-mono text-xs" to="/action-guard">
            Open Action Guard
          </Link>
        </p>
      </section>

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
          <li>An optional public statement can be anchored after a seal. The topic stores hashes of the package, the plaintext, and the signatures. It does not store the key, the file, or a homomorphic evaluation key. A classical SNARK is not used. The signature bytes are a separate .qpredicate file, not the signatures inside the .qvault. <a className="underline" href="/tools/check-predicate.mjs">check-predicate.mjs</a> re-checks the topic without this website.</li>
          <li>
            The code review of the vault and the payment matcher is an author review, not an independent audit.{" "}
            <a className="underline" href="/guide/AUTHOR-REVIEW.md">AUTHOR-REVIEW.md</a>. Until an outside review exists, this is not audited.
          </li>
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
              <strong>Built for:</strong> {line.buyer}
            </p>
            <p className="mt-2 text-base leading-relaxed">{line.uniqueness}</p>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              <strong>Resistance:</strong> {line.resistance}
            </p>
            <p className="mt-2 font-mono text-sm" data-testid="product-price">{line.price}</p>
            {line.modules.length ? (
              <p className="mt-2 text-sm text-muted">Modules, not separate products: {line.modules.join(", ")}.</p>
            ) : null}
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
        <h2 className="font-serif text-2xl">Modules that power the four products</h2>
        <p className="mt-2 text-sm leading-relaxed">
          Witness, attest, auction, royalty gate, bridge fraud, fault, consume, offer, cage, and the stage pages stay on the desk. They are tools inside the four products above. They are not five more businesses.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          {[
            ["/segwit", "Witness"],
            ["/attest", "Attest"],
            ["/auction2", "Auction"],
            ["/royalty-gate", "Royalty"],
            ["/bridge-fraud", "Bridge fraud"],
            ["/fault", "Fault"],
            ["/consume", "Consume"],
            ["/offer", "Offer"],
            ["/cage", "Cage"],
            ["/relay", "Relay"],
          ].map(([to, label]) => (
            <Link key={to} to={to} className="border border-line px-3 py-1 font-mono text-xs">
              {label}
            </Link>
          ))}
        </div>
        <p className="mt-4 text-sm">
          Nothing on this page is a dollar invoice. Testnet charges are HBAR and QVUSD only.{" "}
          <Link to="/swap" className="underline">Swap HBAR → QVUSD</Link>.
        </p>
      </section>
    </main>
  );
}
