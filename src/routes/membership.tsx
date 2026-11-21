import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { checkMembershipPack, hex, memberLeaf, MEMBERSHIP, openMembership, random32, STANDARD } from "@/lib/midnight/membership.mjs";
import { useSeat } from "@/components/qvitrn/seat-bar";
import { writeSeat } from "@/lib/rail/client";
import { ProofServerPanel } from "@/components/qvitrn/proof-server";

export const Route = createFileRoute("/membership")({
  head: () => ({ meta: [{ title: "Membership · Midnight Preview · Q-VITRN" }] }),
  component: MembershipPage,
});

type Card = { role: string; secret: Uint8Array; nonce: Uint8Array; leaf: string };

function download(name: string, value: string) {
  const blob = new Blob([value], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function MembershipPage() {
  const seat = useSeat();
  const midnight = seat.chain === "midnight";
  const [role, setRole] = useState("signer");
  const [cards, setCards] = useState<Card[]>([]);
  const [leaves, setLeaves] = useState<Uint8Array[]>([]);
  const [spent, setSpent] = useState<Set<string>>(() => new Set());
  const [pick, setPick] = useState(0);
  const [result, setResult] = useState("");
  const [receipt, setReceipt] = useState<{ root: string; nullifier: string } | null>(null);
  const [packText, setPackText] = useState("");
  const [checkNote, setCheckNote] = useState("");
  const enrolled = useMemo(() => cards.map((card) => card.leaf), [cards]);

  async function addMember() {
    const secret = random32();
    const nonce = random32();
    const leaf = await memberLeaf(secret, nonce);
    const next = { role: role.trim() || "signer", secret, nonce, leaf: hex(leaf) };
    setCards((prev) => [...prev, next]);
    setLeaves((prev) => [...prev, leaf]);
    setResult("One leaf is on the roll. The member card stays in this tab until you download it. A published roll stores the leaf, not the card.");
  }

  async function prove() {
    const card = cards[pick];
    if (!card) {
      setResult("Enroll a member first. No proof was attempted.");
      return;
    }
    const opened = await openMembership({ secret: card.secret, nonce: card.nonce, index: pick, leaves, spent });
    setResult(opened.detail);
    if (opened.ok && opened.nullifier && opened.root && opened.leaf && opened.path) {
      setReceipt({ root: opened.root, nullifier: opened.nullifier });
      setPackText(JSON.stringify({ standard: STANDARD, root: opened.root, nullifier: opened.nullifier, leaf: opened.leaf, path: opened.path }, null, 2));
      setSpent((prev) => new Set(prev).add(opened.nullifier));
      setCheckNote("");
      return;
    }
    if (opened.root && opened.nullifier) setReceipt({ root: opened.root, nullifier: opened.nullifier });
  }

  async function checkPack() {
    let pack: { leaf?: string; root?: string; nullifier?: string; path?: { side?: string; sibling?: string }[] };
    try {
      pack = JSON.parse(packText);
    } catch {
      setCheckNote("That text is not JSON. Nothing was checked.");
      return;
    }
    const checked = await checkMembershipPack(pack, spent);
    setCheckNote(checked.detail);
  }

  if (!midnight) {
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-10" data-page="membership-other">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">{seat.name}</p>
        <h1 className="font-serif text-4xl">Membership is the Person 1 desk.</h1>
        <p className="text-lg">This seat does not enroll a roll or check a membership pack. Switch to Person 1 to use that desk.</p>
        <button type="button" className="w-fit min-h-11 border border-ink px-3 font-mono text-xs" onClick={() => writeSeat("1")}>
          Use Person 1
        </button>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-10" data-page="membership">
      <p className="font-mono text-xs tracking-widest text-copper uppercase">Midnight Preview · browser desk · circuit not deployed</p>
      <h1 className="font-serif text-4xl">Let an approved signer prove they are on the roll.</h1>
      <ul className="grid gap-2 text-sm sm:grid-cols-3">
        <li className="border border-line px-3 py-2"><strong>What this page does.</strong> It enrolls leaf hashes, proves once, and checks a verifier pack in this browser.</li>
        <li className="border border-line px-3 py-2"><strong>What you need.</strong> Nothing outside this page for the proof. No wallet and no faucet.</li>
        <li className="border border-line px-3 py-2"><strong>What you get.</strong> A public receipt (root and nullifier) and a verifier pack your own checker can recompute.</li>
      </ul>
      <p className="text-sm leading-relaxed">
        A project uses it like this. Enroll the people allowed to act. Give each person a member card, and do not publish the card.
        They prove once and hand you the public receipt. Your checker posts the verifier pack to <span className="font-mono">/api/membership</span>.
        The published circuits are <a className="underline" href="/papers/member-allowlist.compact">member-allowlist.compact</a> and <a className="underline" href="/papers/seal-allow.compact">seal-allow.compact</a>.
        seal-allow.anchor takes a desk id and an evidence digest. It checks the roll and does not disclose which leaf. The public state is those two fields and a nullifier.
        Both compile with toolchain 0.36.1. The hashes are in <a className="underline" href="/papers/compact-build.json">compact-build.json</a>.
        Neither has a Preview address. This page stays a rehearsal, not an on-chain call, until a proof server is reachable and a contract from that source is deployed.
        This desk uses SHA-256. Compact persistentHash is a different hash. Do not treat a match here as a chain proof.
        A checker who holds the verifier pack can see the leaf. The public receipt does not include it.
        Hiding the leaf from the ledger is what seal-allow.anchor does. A checker who holds the verifier pack still sees the leaf. That circuit is not deployed.
      </p>
      <p className="text-sm" data-testid="membership-mode">Rehearsal, not on-chain. A reachable proof server does not deploy this circuit.</p>
      <p className="mt-2 text-sm">In the five-layer pattern this is the application-verifies step for membership: the browser holds the member card, the app recomputes the leaf and nullifier with SHA-256, and the Compact circuit (when deployed) would commit the root and nullifier without revealing the card. The wallet would only authorize the call; the ledger would record the call.</p>
      <ProofServerPanel />
      <section className="flex flex-col gap-3 border border-line p-4">
        <h2 className="font-serif text-2xl">1. Enroll the roll</h2>
        <p className="text-sm">Each press adds one secret in this tab and one public leaf. Depth {MEMBERSHIP.depth}, up to {MEMBERSHIP.leaves} leaves. The role name is a label for you. It is not inside the leaf.</p>
        <label className="text-sm">
          Role label, kept off the leaf
          <input className="mt-1 block w-full max-w-xs border border-line bg-paper px-2 py-1" value={role} onChange={(event) => setRole(event.target.value)} />
        </label>
        <button type="button" className="w-fit min-h-11 bg-seal px-3 font-mono text-xs text-seal-ink" data-testid="membership-enroll" onClick={() => void addMember()}>
          Enroll one member
        </button>
        <ul className="flex flex-col gap-2 font-mono text-xs">
          {enrolled.map((leaf, index) => (
            <li key={leaf} className="flex flex-wrap items-center gap-2">
              <span>{cards[index]?.role} · leaf {index} {leaf.slice(0, 16)}…</span>
              <button
                type="button"
                className="border border-line px-2 py-1"
                onClick={() => download(`member-card-${index}.json`, JSON.stringify({ standard: STANDARD, role: cards[index]?.role, secret: hex(cards[index].secret), nonce: hex(cards[index].nonce), leaf }, null, 2))}
              >
                Download member card
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-3 border border-line p-4">
        <h2 className="font-serif text-2xl">2. Prove once</h2>
        <label className="text-sm">
          Which enrolled card
          <input className="mt-1 block w-24 border border-line bg-paper px-2 py-1" inputMode="numeric" value={pick} onChange={(event) => setPick(Number(event.target.value) || 0)} />
        </label>
        <button type="button" className="w-fit min-h-11 border border-ink px-3 font-mono text-xs" data-testid="membership-prove" disabled={!cards.length} onClick={() => void prove()}>
          Prove membership
        </button>
        {result ? <p className="text-sm" data-testid="membership-result">{result}</p> : null}
        {receipt ? (
          <div className="break-all border border-line p-3 font-mono text-xs" data-testid="membership-receipt">
            <p>root {receipt.root}</p>
            <p>nullifier {receipt.nullifier}</p>
            <p>spent on this desk {spent.size}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="border border-ink px-2 py-1" onClick={() => download("membership-receipt.json", JSON.stringify({ standard: STANDARD, root: receipt.root, nullifier: receipt.nullifier, chainChecked: false }, null, 2))}>
                Download public receipt
              </button>
            </div>
          </div>
        ) : null}
      </section>
      <section className="flex flex-col gap-3 border border-line p-4">
        <h2 className="font-serif text-2xl">3. Check a pack</h2>
        <p className="text-sm">Paste a verifier pack, or leave the one this page just wrote. The check recomputes the path. It does not ask Preview.</p>
        <textarea className="min-h-36 border border-line bg-paper p-3 font-mono text-xs" data-testid="membership-pack" value={packText} onChange={(event) => setPackText(event.target.value)} placeholder="Verifier pack JSON" />
        <button type="button" className="w-fit min-h-11 border border-ink px-3 font-mono text-xs" data-testid="membership-check" disabled={!packText.trim()} onClick={() => void checkPack()}>
          Check pack
        </button>
        {checkNote ? <p className="text-sm" data-testid="membership-check-note">{checkNote}</p> : null}
      </section>
      <p className="text-sm">
        Seal and Verify stay on their own pages. <Link className="underline" to="/seal">Seal</Link> · <Link className="underline" to="/verify">Verify</Link>
        {" · "}
        <span className="font-mono">POST /api/membership</span>
      </p>
    </main>
  );
}
