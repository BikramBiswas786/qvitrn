import { createFileRoute, Link } from "@tanstack/react-router";
import { TOPIC_ID } from "@/lib/qvitrn/constants";

export const Route = createFileRoute("/why")({ component: Why });

const today = [
  {
    name: "Do nothing",
    how: "Keep ECDSA and Ed25519. Wait for the chain to add a post-quantum account key.",
    limit: "A large-scale quantum attacker running Shor’s algorithm would forge those signatures. Hedera has pointed at native support around 2027.",
  },
  {
    name: "Classical timestamp",
    how: "A public timestamp service, or a plain HCS document stamp. Hash the file, write the hash.",
    limit: "The hash is public. The identity behind it is still a classical key.",
  },
  {
    name: "PDF and e-sign",
    how: "An e-signature service or a notary. RSA or ECDSA over the file.",
    limit: "The same classical keys. The signature is not a consensus message anyone can re-read.",
  },
  {
    name: "Content address",
    how: "Git, IPFS, a CID. The bytes name themselves.",
    limit: "No signer, no time, no fee. A hash is not an identity.",
  },
];

function Why() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">Why post-quantum seals, and why now</h1>
      <p className="text-base leading-relaxed text-muted">
        Records signed today with ECDSA or RSA may need to hold up for decades. Q-VITRN seals them now with a NIST
        post-quantum signature, on a public ledger anyone can re-read. It is software, not quantum hardware: the word that fits is
        post-quantum. The signature is ML-DSA-65, a lattice scheme standardized by NIST. The ledger is Hedera
        Consensus Service. The circuit on the home page is a three-qubit check on an ordinary machine.
      </p>
      <h2 className="font-serif text-2xl">The problem</h2>
      <p className="text-sm leading-relaxed text-muted">
        Most public ledgers, Hedera included, authorize transactions with ECDSA or Ed25519. Those schemes are secure against
        today’s computers. They are not secure against a large-scale quantum attack. Until a chain accepts an ML-DSA
        account key, there is no native place to put a lattice signature. An ML-DSA-65 signature is 3,309 bytes. A
        consensus message stops at 1,024. So the signature cannot ride the topic even if you wanted it to.
      </p>
      <h2 className="font-serif text-2xl">What people do now</h2>
      <ul className="flex flex-col gap-3">
        {today.map((row) => (
          <li key={row.name} className="ruled bg-paper px-3 py-3">
            <h3 className="font-serif text-xl">{row.name}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">{row.how}</p>
            <p className="mt-1 text-sm leading-relaxed text-ink">{row.limit}</p>
          </li>
        ))}
      </ul>
      <h2 className="font-serif text-2xl">What this desk does instead</h2>
      <p className="text-sm leading-relaxed text-muted">
        The browser cuts an ML-DSA-65 key and signs a canonical document. The operator verifies the lattice signature
        on an ordinary machine, then writes only a SHA-384 of the document and a SHA-384 of the signature to topic{" "}
        {TOPIC_ID}. The raw signature stays with the signer. Anyone can paste the document later and check that its
        hash is on the topic. Checking is free. Issuing is paid, in testnet QVUSD, which is not a dollar.
      </p>
      <h2 className="font-serif text-2xl">Who leaves what they have</h2>
      <p className="text-sm leading-relaxed text-muted">
        Most people will not leave a production notary, an e-signature service, or a timestamp service for a testnet desk. The person
        who has a reason is the one who needs the lattice property before the chain has a native key: a developer
        rehearsing the 2027 migration, a researcher who wants a public commitment of a lattice signature, or a
        counterparty who already holds the text and only needs to see that its hash was written. They do not come
        for a quantum processor. They come because the classical alternatives cannot show an ML-DSA signature at
        all.
      </p>
      <p className="text-sm leading-relaxed text-muted">
        Launch here means testnet, with the topic and the token already open. It does not mean mainnet, a dollar, or
        a fee someone has agreed to pay.
      </p>
    </main>
  );
}
