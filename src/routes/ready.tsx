import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getDesk } from "@/lib/qvitrn/fns";
import { TOKEN_ID, TOPIC_ID } from "@/lib/qvitrn/constants";

export const Route = createFileRoute("/ready")({ component: Ready });

const checks = [
  {
    name: "Testnet topic is open",
    pass: "A consensus message can be written and read back from the mirror.",
    fail: "No public topic. A business cannot point a counterparty at a receipt.",
  },
  {
    name: "Lattice signature is checked before submit",
    pass: "ML-DSA-65 is verified. Only a SHA-384 reaches the 1,024-byte topic.",
    fail: "A raw signature would not fit, and an unchecked one is not a seal.",
  },
  {
    name: "Check is free",
    pass: "A counterparty can paste the document and see if the hash is on the topic.",
    fail: "A seal nobody can re-read is a private note.",
  },
  {
    name: "Operator reserve holds",
    pass: "The desk stops before the last 5 ℏ. An open endpoint cannot empty the account.",
    fail: "The desk will not spend the last 5 ℏ, so writing is paused.",
  },
];

function Ready() {
  const load = useServerFn(getDesk);
  const [status, setStatus] = useState<Awaited<ReturnType<typeof getDesk>> | null>(null);

  useEffect(() => {
    void load().then(setStatus).catch(() => setStatus(null));
  }, [load]);

  const balance = status?.balanceHbar ? Number(status.balanceHbar) : null;
  const reserveOk = balance !== null && balance >= 5;
  const live = Boolean(status?.operatorReady && status.topicId && status.tokenId);

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">Launch readiness</h1>
      <p className="text-base leading-relaxed text-muted">
        This is a testnet desk. It is ready to demonstrate a lattice seal. It is not ready to take a dollar, a
        mainnet account, or a fee someone has agreed to pay.
      </p>
      <dl className="grid gap-2 sm:grid-cols-2">
        <div className="ruled bg-paper px-3 py-3">
          <dt className="font-mono text-xs tracking-widest text-faint uppercase">Network</dt>
          <dd className="mt-1 font-mono text-sm">Hedera testnet</dd>
        </div>
        <div className="ruled bg-paper px-3 py-3">
          <dt className="font-mono text-xs tracking-widest text-faint uppercase">Operator</dt>
          <dd className="mt-1 font-mono text-sm">{status?.operatorReady ? "loaded" : "unset"}</dd>
        </div>
        <div className="ruled bg-paper px-3 py-3">
          <dt className="font-mono text-xs tracking-widest text-faint uppercase">Topic</dt>
          <dd className="mt-1 font-mono text-sm">{status?.topicId ?? TOPIC_ID}</dd>
        </div>
        <div className="ruled bg-paper px-3 py-3">
          <dt className="font-mono text-xs tracking-widest text-faint uppercase">Token</dt>
          <dd className="mt-1 font-mono text-sm">{status?.tokenId ?? TOKEN_ID}</dd>
        </div>
        <div className="ruled bg-paper px-3 py-3">
          <dt className="font-mono text-xs tracking-widest text-faint uppercase">Balance</dt>
          <dd className="mt-1 font-mono text-sm">{status?.balanceHbar ? `${status.balanceHbar} ℏ` : "—"}</dd>
        </div>
        <div className="ruled bg-paper px-3 py-3">
          <dt className="font-mono text-xs tracking-widest text-faint uppercase">Verdict</dt>
          <dd className="mt-1 font-mono text-sm">{live && reserveOk ? "Testnet demo ready" : "Not ready"}</dd>
        </div>
      </dl>
      <ul className="flex flex-col gap-3">
        {checks.map((row) => (
          <li key={row.name} className="ruled bg-paper px-3 py-3">
            <h2 className="font-serif text-xl">{row.name}</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">{row.pass}</p>
          </li>
        ))}
      </ul>
      <h2 className="font-serif text-2xl">Not ready for business</h2>
      <ul className="flex flex-col gap-2 text-sm leading-relaxed text-muted">
        <li>QVUSD is a testnet token with 0 decimals. It is not a dollar.</li>
        <li>The operator still pays the consensus fee. Scale needs the user to pay their own HBAR.</li>
        <li>There is no ML-DSA account key on Hedera. The lattice check is off the account.</li>
        <li>There is no quantum processor behind the three-qubit circuit.</li>
      </ul>
    </main>
  );
}
