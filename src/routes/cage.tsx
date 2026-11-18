import { createFileRoute } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useState } from "react";
import { CAGE_HONESTY } from "@/lib/qvitrn/lattice-cage";
import { QuickRun } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/cage")({ component: function MidnightGated() {
    return <MidnightRoute kind="cage"><CagePage /></MidnightRoute>;
  } });

function hashscanTx(id: string): string {
  const text = id.replace("@", "-").replace(/\.(\d+)$/, "-$1");
  if (text.startsWith("0x")) return `https://hashscan.io/testnet/transaction/${text}`;
  return `https://hashscan.io/testnet/transaction/${text}`;
}

function CagePage() {
  const [receipt, setReceipt] = useState("");
  const [busy, setBusy] = useState(false);

  async function check() {
    setBusy(true);
    try {
      const res = await fetch("/api/cage");
      setReceipt(JSON.stringify(await res.json(), null, 2));
    } catch {
      setReceipt("The cage check did not answer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">Lattice cage</p>
      <h1 className="mt-2 font-serif text-4xl">A no-admin contract with one pre-sealed exit</h1>
      <QuickRun ids={["cage"]} />
      <p className="mt-4 text-lg leading-relaxed">
        The contract does not verify ML-DSA on-chain. At deployment the operator sealed one Merkle leaf: recipient,
        amount, nonce, and keccak256 of an ML-DSA-65 signature. Anyone can call release with that leaf, and it pays
        only that recipient, once. The lattice signature is checked off-chain, by this page's server route and by
        anyone who reads the public file. The operator chose the sealed leaf, so the lattice signature adds no
        on-chain protection. What the contract does show is narrower: with no admin key, the operator's ECDSA key
        could not pull the token or change the code.
      </p>
      <p className="mt-4 text-lg leading-relaxed text-ink/90">{CAGE_HONESTY}</p>
      <p className="mt-4 text-base leading-relaxed">
        One QVUSD was locked in contract 0.0.11375395. The operator account tried to pull it back and the network
        answered INVALID_SIGNATURE. A wrong leaf reverted. The sealed leaf paid 0.0.10728892. The same leaf reverted
        the second time. A contract update was refused as MODIFYING_IMMUTABLE_CONTRACT.
      </p>
      <ul className="mt-6 space-y-2 font-mono text-sm">
        <li>
          <a className="underline" href="https://hashscan.io/testnet/contract/0.0.11375395">
            Contract 0.0.11375395
          </a>
        </li>
        <li>
          <a className="underline" href={hashscanTx("0.0.10015230@1794197506.160784478")}>
            Drain refused
          </a>
        </li>
        <li>
          <a className="underline" href={hashscanTx("0x663535eb50133f6dae947300afa27eeddf490aa5951978493247279fea7d324d")}>
            Leaf release
          </a>
        </li>
        <li>Topic 0.0.11345042 sequence 225. Witness file 0.0.11375403.</li>
      </ul>
      <button
        type="button"
        className="mt-8 min-h-11 border border-ink bg-paper px-4 font-mono text-sm"
        disabled={busy}
        onClick={check}
      >
        {busy ? "Checking" : "Check the signature off-chain"}
      </button>
      {receipt ? <pre className="mt-4 overflow-x-auto border border-line bg-paper p-4 font-mono text-xs">{receipt}</pre> : null}
    </main>
  );
}
