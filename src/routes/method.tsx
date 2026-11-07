import { createFileRoute, Link } from "@tanstack/react-router";
import { HCS_MAX_BYTES, ML_DSA_65, NETWORK_FEE_BPS, TOKEN_CREATE_TX, TOKEN_ID, TOPIC_ID } from "@/lib/qvitrn/constants";

export const Route = createFileRoute("/method")({ component: Method });

const rows = [
  ["Intent", "q-vitrn/intent@1"],
  ["Anchor", "q-vitrn/anchor@1"],
  ["Public key", `${ML_DSA_65.publicKeyBytes} bytes`],
  ["Secret key", `${ML_DSA_65.secretKeyBytes} bytes`],
  ["Signature", `${ML_DSA_65.signatureBytes} bytes`],
  ["HCS cap", `${HCS_MAX_BYTES} bytes`],
  ["Fee", `${NETWORK_FEE_BPS} bps, floored`],
  ["Topic", TOPIC_ID],
  ["QVUSD", TOKEN_ID],
  ["Token create", TOKEN_CREATE_TX],
];

const sources = [
  ["Starstream", "https://starstream.nightstream.dev/"],
  ["Code", "https://github.com/LFDT-Nightstream/Starstream"],
  ["High-level talk", "https://www.youtube.com/watch?v=zzk-hVfNW1A"],
  ["Lower-level talk", "https://www.youtube.com/watch?v=qjoSF7EV0BQ"],
  ["Neo folding", "https://eprint.iacr.org/2025/294"],
  ["Par", "https://faiface.github.io/par-lang/"],
  ["Effekt", "https://effekt-lang.org/"],
  ["Sway", "https://fuellabs.github.io/sway/"],
];

function Method() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-[0.18em] text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">The method</h1>
      <p className="text-base leading-relaxed text-muted">
        The browser cuts an ML-DSA-65 key and signs the canonical intent. The operator server verifies that
        signature, then writes only the SHA-384 commitments to Hedera Consensus Service. The raw lattice bytes never
        enter the topic. After the receipt says SUCCESS, the same operator mints QVUSD and transfers the net.
      </p>
      <dl className="grid gap-2 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label} className="ruled bg-paper px-3 py-3">
            <dt className="font-mono text-xs tracking-widest text-faint uppercase">{label}</dt>
            <dd className="mt-1 font-mono text-sm break-all">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm leading-relaxed text-muted">
        One QVUSD equals one micro-USD because the token decimals are 0. One dollar is 1,000,000 tokens. The protocol
        fee is floor(gross × 150 / 10000) and stays on the treasury. The payee receives net. A prepared packet is not
        a receipt. Sequence numbers and token transfers appear only after a testnet receipt says SUCCESS.
      </p>
      <h2 className="font-serif text-2xl">The circuit</h2>
      <p className="text-sm leading-relaxed text-muted">
        Four programs run as a statevector on the machine you are using: a Bell pair, Deutsch’s one-query bit, a GHZ
        parity, and one layer of QAOA on a triangle. The local Bell tape is 500000 ppm on 00 and on 11. The ibm_fez
        tape, sequence 29, is 53, 45, and 2 counts on 00, 11, and 10. They are not the same result. The ceiling is
        three qubits. The operator runs the same gates and refuses the anchor if the probability tape differs. That
        is a check, not a quantum processor, and not blind quantum computing.
      </p>
      <h2 className="font-serif text-2xl">A different machine</h2>
      <p className="text-sm leading-relaxed text-muted">
        Starstream, from the Nightstream working group, is a coroutine language aimed at a zkVM. Its shape is UTXO,
        and it wants lattice folding (Neo) so a program can update private state and fold the proof. That is not this
        desk. Q-VITRN does not execute Starstream, does not produce a Nightstream proof, and does not treat a folding
        scheme as an HCS message. The lattice here is only ML-DSA-65, checked before the anchor.
      </p>
      <ul className="flex flex-col gap-2 font-mono text-xs">
        {sources.map(([label, href]) => (
          <li key={href}>
            <a className="underline decoration-line underline-offset-4" href={href}>
              {label}
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}