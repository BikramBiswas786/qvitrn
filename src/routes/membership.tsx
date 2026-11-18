import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { hex, memberLeaf, MEMBERSHIP, openMembership, random32 } from "@/lib/midnight/membership.mjs";
import { useSeat } from "@/components/qvitrn/seat-bar";
import { writeSeat } from "@/lib/rail/client";

export const Route = createFileRoute("/membership")({
  head: () => ({ meta: [{ title: "Membership · Midnight Preview · Q-VITRN" }] }),
  component: MembershipPage,
});

type Card = { secret: Uint8Array; nonce: Uint8Array; leaf: string };

function MembershipPage() {
  const seat = useSeat();
  const midnight = seat.chain === "midnight";
  const [cards, setCards] = useState<Card[]>([]);
  const [leaves, setLeaves] = useState<Uint8Array[]>([]);
  const [spent, setSpent] = useState<Set<string>>(() => new Set());
  const [pick, setPick] = useState(0);
  const [result, setResult] = useState("");
  const [publicResult, setPublicResult] = useState<{ root?: string; nullifier?: string } | null>(null);
  const enrolled = useMemo(() => leaves.map((leaf) => hex(leaf)), [leaves]);

  async function addMember() {
    const secret = random32();
    const nonce = random32();
    const leaf = await memberLeaf(secret, nonce);
    setCards((prev) => [...prev, { secret, nonce, leaf: hex(leaf) }]);
    setLeaves((prev) => [...prev, leaf]);
    setResult("A leaf was enrolled. The page keeps the secret in this tab so you can rehearse the proof. A published roll would store only the leaf.");
  }

  async function prove() {
    const card = cards[pick];
    if (!card) {
      setResult("Enroll a member first. No proof was attempted.");
      return;
    }
    const opened = await openMembership({ secret: card.secret, nonce: card.nonce, index: pick, leaves, spent });
    setResult(opened.detail);
    setPublicResult(opened.ok || opened.nullifier ? { root: opened.root, nullifier: opened.nullifier } : null);
    if (opened.ok && opened.nullifier) setSpent((prev) => new Set(prev).add(opened.nullifier));
  }

  if (!midnight) {
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-10" data-page="membership-other">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">{seat.name}</p>
        <h1 className="font-serif text-4xl">This desk is Midnight Preview.</h1>
        <p className="text-lg">Anonymous membership is a Preview circuit design. This page does not write a Hedera receipt and does not move a Sepolia unit.</p>
        <button type="button" className="w-fit min-h-11 bg-[#e85d04] px-3 font-mono text-xs text-[#1a0d09]" onClick={() => writeSeat("1")}>
          Use Person 1
        </button>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-10" data-page="membership">
      <p className="font-mono text-xs tracking-widest text-copper uppercase">Midnight Preview · not deployed</p>
      <h1 className="font-serif text-4xl">Prove you are allowed, without saying which signer you are.</h1>
      <ul className="grid gap-2 text-sm sm:grid-cols-3">
        <li className="border border-line px-3 py-2"><strong>What this page does.</strong> It enrolls leaf hashes and checks one membership proof in this browser.</li>
        <li className="border border-line px-3 py-2"><strong>What you need.</strong> Nothing outside this page. No wallet, no faucet, no proof server.</li>
        <li className="border border-line px-3 py-2"><strong>What you get.</strong> A root and a nullifier. The leaf index is not in the public result. A second proof with the same secret is refused.</li>
      </ul>
      <p className="text-sm leading-relaxed">
        The published circuit is <a className="underline" href="/papers/member-allowlist.compact">member-allowlist.compact</a>.
        It is source. It has not been compiled here and it has no Preview address. A real circuit call would need Lace or 1AM, DUST, and a proof server on localhost:6300.
        This rehearsal uses SHA-256. Compact’s persistentHash is a different hash. Do not treat a match here as a chain proof.
      </p>
      <section className="flex flex-col gap-3 border border-line p-4">
        <h2 className="font-serif text-2xl">1. Enroll leaves</h2>
        <p className="text-sm">Each press adds one secret in this tab and one public leaf. Depth {MEMBERSHIP.depth}, up to {MEMBERSHIP.leaves} leaves.</p>
        <button type="button" className="w-fit min-h-11 bg-[#e85d04] px-3 font-mono text-xs text-[#1a0d09]" onClick={() => void addMember()}>
          Enroll one member
        </button>
        <ul className="flex flex-col gap-1 font-mono text-xs">
          {enrolled.map((leaf, index) => (
            <li key={leaf}>leaf {index} {leaf.slice(0, 16)}…</li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-3 border border-line p-4">
        <h2 className="font-serif text-2xl">2. Prove once</h2>
        <label className="text-sm">
          Private index, kept off the public result
          <input className="mt-1 block w-24 border border-line bg-paper px-2 py-1" inputMode="numeric" value={pick} onChange={(event) => setPick(Number(event.target.value) || 0)} />
        </label>
        <button type="button" className="w-fit min-h-11 border border-ink px-3 font-mono text-xs" disabled={!cards.length} onClick={() => void prove()}>
          Prove membership
        </button>
        {result ? <p className="text-sm">{result}</p> : null}
        {publicResult?.root ? (
          <div className="break-all font-mono text-xs">
            <p>root {publicResult.root}</p>
            <p>nullifier {publicResult.nullifier}</p>
            <p>spent nullifiers {spent.size}</p>
          </div>
        ) : null}
      </section>
      <p className="text-sm">
        Seal and Verify stay on their own pages. <Link className="underline" to="/seal">Seal</Link> · <Link className="underline" to="/verify">Verify</Link>
      </p>
    </main>
  );
}
