import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useEffect, useState } from "react";
import { generateMlDsa65, signMlDsa65 } from "@/lib/qvitrn/mldsa";
import { toHex, utf8 } from "@/lib/qvitrn/bytes";
import { readAccount } from "@/lib/qvitrn/wallet";
import { QuickRun } from "@/components/qvitrn/quick-run";
import { AUCTION2_HONESTY, AUCTION2_REVEAL_SCHEMA, bidCommitmentOf, type Auction2BidReveal } from "@/lib/qvitrn/auction2";
import { TOPIC_ID } from "@/lib/qvitrn/constants";

export const Route = createFileRoute("/auction2")({ component: function MidnightGated() {
    return <MidnightRoute kind="auction2"><Auction2Page /></MidnightRoute>;
  } });

type ApiErr = { ok: false; detail: string };

function Auction2Page() {
  const [auctionId, setAuctionId] = useState(() => `a2-${Date.now().toString(36).slice(-8)}`);
  const [accountId, setAccountId] = useState("");
  useEffect(() => {
    // The bid is recorded for the connected wallet's account, not the desk operator.
    setAccountId((prev) => prev || readAccount() || "");
  }, []);
  const [price, setPrice] = useState(1);
  const [size, setSize] = useState(1);
  const [salt, setSalt] = useState(() => `s${Date.now().toString(36).slice(-6)}`);
  const [commitment, setCommitment] = useState("");
  const [pqPkHex, setPqPkHex] = useState("");
  const [pqSignatureHex, setPqSignatureHex] = useState("");
  const [drandRound, setDrandRound] = useState<number | null>(null);
  const [drandRandomness, setDrandRandomness] = useState("");
  const [seedCanonical, setSeedCanonical] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(AUCTION2_HONESTY);
  const [receipt, setReceipt] = useState<string | null>(null);

  function reveal(): Auction2BidReveal {
    return { v: AUCTION2_REVEAL_SCHEMA, auctionId, accountId, price, size, salt };
  }

  async function loadDrand() {
    setBusy(true);
    try {
      const res = await fetch("/api/auction2");
      const body = (await res.json()) as { ok: true; round: number; randomness: string; qrng: false } | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setDrandRound(body.round);
      setDrandRandomness(body.randomness);
      setNote(`drand round ${body.round}. qrng=false (no certified source wired).`);
    } catch {
      setNote("drand fetch failed.");
    } finally {
      setBusy(false);
    }
  }

  async function previewCommit() {
    setBusy(true);
    try {
      const r = reveal();
      const c = bidCommitmentOf(r);
      setCommitment(c);
      setNote(`Commitment ${c.slice(0, 24)}…`);
    } finally {
      setBusy(false);
    }
  }

  async function anchorCommit() {
    setBusy(true);
    setReceipt(null);
    try {
      const r = reveal();
      const c = commitment || bidCommitmentOf(r);
      setCommitment(c);
      const res = await fetch("/api/auction2", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "commit",
          auctionId,
          accountId,
          commitment: c,
          pkSha384: "",
        }),
      });
      const body = (await res.json()) as Record<string, unknown> & { ok: boolean; detail?: string };
      setReceipt(JSON.stringify(body, null, 2));
      setNote(body.ok ? `Commit anchored on ${TOPIC_ID}.` : String(body.detail));
    } catch {
      setNote("commit failed.");
    } finally {
      setBusy(false);
    }
  }

  async function buildSeedCanonical() {
    setBusy(true);
    try {
      if (drandRound == null || !drandRandomness) {
        setNote("Load drand first.");
        return;
      }
      const res = await fetch("/api/auction2", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "seed-canonical",
          auctionId,
          drandRound,
          drandRandomness,
          certifiedSlot: null,
        }),
      });
      const body = (await res.json()) as { ok: true; canonical: string; honesty: string } | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setSeedCanonical(body.canonical);
      setNote(body.honesty);
    } catch {
      setNote("seed-canonical failed.");
    } finally {
      setBusy(false);
    }
  }

  async function draw() {
    setBusy(true);
    setReceipt(null);
    try {
      if (!/^0\.0\.[1-9][0-9]*$/.test(accountId)) {
        setNote("Connect a wallet above (or type your 0.0.x account) first. The bid is recorded for that account.");
        return;
      }
      // One stable drand round: load it, build the seed canonical for exactly that round, and sign it
      // in this browser with a fresh ML-DSA-65 key unless you pasted your own.
      let round = drandRound;
      let randomness = drandRandomness;
      if (round == null || !randomness) {
        const d = (await (await fetch("/api/auction2")).json()) as { ok: boolean; round: number; randomness: string; detail?: string };
        if (!d.ok) {
          setNote(d.detail ?? "drand did not answer.");
          return;
        }
        round = d.round;
        randomness = d.randomness;
        setDrandRound(round);
        setDrandRandomness(randomness);
      }
      let pk = pqPkHex;
      let sig = pqSignatureHex;
      if (!pk || !sig) {
        const seedRes = (await (
          await fetch("/api/auction2", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ op: "seed-canonical", auctionId, drandRound: round, drandRandomness: randomness, certifiedSlot: null }),
          })
        ).json()) as { ok: boolean; canonical?: string; detail?: string };
        if (!seedRes.ok || !seedRes.canonical) {
          setNote(seedRes.detail ?? "seed canonical failed.");
          return;
        }
        setSeedCanonical(seedRes.canonical);
        const keys = generateMlDsa65();
        pk = toHex(keys.publicKey);
        sig = toHex(signMlDsa65(utf8(seedRes.canonical), keys.secretKey));
        setPqPkHex(pk);
        setPqSignatureHex(sig);
      }
      const r = reveal();
      const c = commitment || bidCommitmentOf(r);
      const res = await fetch("/api/auction2", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "draw",
          mode: "dual-path",
          auctionId,
          reveals: [r],
          commitments: [{ accountId, commitment: c }],
          pqPkHex: pk,
          pqSignatureHex: sig,
          drandRound: round,
          certifiedSlot: null,
        }),
      });
      const body = (await res.json()) as Record<string, unknown> & { ok: boolean; detail?: string };
      setReceipt(JSON.stringify(body, null, 2));
      setNote(body.ok ? String(body.detail ?? "draw ok") : String(body.detail));
    } catch {
      setNote("draw failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <p className="font-mono text-xs uppercase tracking-widest text-muted">I4 Dual-path randomness · mode=dual-path (additive to /auction drand)</p>
      <h1 className="mt-2 font-serif text-4xl">Auction2</h1>
      <p className="mt-4 text-sm leading-relaxed text-ink/80">{AUCTION2_HONESTY}</p>
      <p className="mt-2 font-mono text-xs text-muted">
        Topic {TOPIC_ID}. qrng stays false unless a real certified source is wired.{" "}
        <Link to="/ladder" className="underline">
          Ladder
        </Link>
      </p>

      <QuickRun ids={["auction2"]} />

      <section className="mt-8 grid gap-4">
        <p className="text-sm text-ink/80">
          Expert mode. Fastest path: connect above, then Anchor commit and Draw winner. Draw loads drand, builds the seed for that exact
          round and signs it with ML-DSA-65 in this browser if the fields below are empty.
        </p>
        <label className="block font-mono text-xs">
          auctionId
          <input className="mt-1 w-full border border-line bg-paper px-3 py-2" value={auctionId} onChange={(e) => setAuctionId(e.target.value)} />
        </label>
        <label className="block font-mono text-xs">
          accountId / price / size / salt
          <div className="mt-1 flex flex-wrap gap-2">
            <input className="flex-1 border border-line bg-paper px-3 py-2" value={accountId} onChange={(e) => setAccountId(e.target.value)} />
            <input type="number" className="w-24 border border-line bg-paper px-3 py-2" value={price} onChange={(e) => setPrice(Number(e.target.value))} />
            <input type="number" className="w-20 border border-line bg-paper px-3 py-2" value={size} onChange={(e) => setSize(Number(e.target.value))} />
            <input className="w-32 border border-line bg-paper px-3 py-2" value={salt} onChange={(e) => setSalt(e.target.value)} />
          </div>
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} className="border border-ink px-3 py-2 font-mono text-xs" onClick={loadDrand}>
            Load drand
          </button>
          <button type="button" disabled={busy} className="border border-ink px-3 py-2 font-mono text-xs" onClick={previewCommit}>
            Preview commitment
          </button>
          <button type="button" disabled={busy} className="border border-ink px-3 py-2 font-mono text-xs" onClick={anchorCommit}>
            Anchor commit
          </button>
          <button type="button" disabled={busy} className="border border-ink px-3 py-2 font-mono text-xs" onClick={buildSeedCanonical}>
            Seed canonical
          </button>
          <button type="button" disabled={busy} className="border border-ink bg-ink px-3 py-2 font-mono text-xs text-paper" onClick={draw}>
            Draw winner
          </button>
        </div>
        <p className="font-mono text-xs text-muted">
          drand round={drandRound ?? "—"} randomness={drandRandomness ? `${drandRandomness.slice(0, 16)}…` : "—"} commitment=
          {commitment ? `${commitment.slice(0, 16)}…` : "—"}
        </p>
        {seedCanonical ? (
          <pre className="overflow-x-auto border border-line bg-paper p-3 font-mono text-[10px]">{seedCanonical}</pre>
        ) : null}
        <label className="block font-mono text-xs">
          ML-DSA-65 pkHex (optional: left empty, Draw makes a fresh key in this browser)
          <textarea className="mt-1 h-20 w-full border border-line bg-paper px-3 py-2 font-mono text-[10px]" value={pqPkHex} onChange={(e) => setPqPkHex(e.target.value)} />
        </label>
        <label className="block font-mono text-xs">
          ML-DSA-65 signatureHex over seed canonical (pqSeed = SHA-384(sig); not a formal VRF)
          <textarea
            className="mt-1 h-24 w-full border border-line bg-paper px-3 py-2 font-mono text-[10px]"
            value={pqSignatureHex}
            onChange={(e) => setPqSignatureHex(e.target.value)}
          />
        </label>
        <p className="text-sm text-ink/80">{note}</p>
        {receipt ? <pre className="overflow-x-auto border border-line bg-paper p-3 font-mono text-[10px]">{receipt}</pre> : null}
      </section>
    </main>
  );
}
