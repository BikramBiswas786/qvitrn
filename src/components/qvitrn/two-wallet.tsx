/**
 * Two-wallet mode (additive) for /bridge-fraud and /royalty-gate: a second real user wallet takes the
 * challenger / beneficiary role instead of a desk test wallet. Open the page in a second browser (or
 * profile) with another MetaMask account, set it up, and paste the number the first wallet shows.
 */
import { useEffect, useState } from "react";
import { EvidenceLinks } from "@/components/qvitrn/evidence";
import { useUserWallet, WalletBar } from "@/components/qvitrn/quick-run";
import { TOPIC_ID } from "@/lib/qvitrn/constants";
import { ONBOARD_TOPIC_ID } from "@/lib/qvitrn/onboard-core.mjs";
import { PARTY_HONESTY } from "@/lib/qvitrn/party";
import { bridgeChallenge, bridgeClaim, bridgeFinalize, bridgeLoad, royaltyCheckpoint, royaltyCollect, royaltyLoadOffer, royaltyOffer, type PartyResult } from "@/lib/qvitrn/party-browser";
import type { Evidence } from "@/lib/qvitrn/recipes";

function param(name: string): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get(name) ?? "";
}

function evidenceOf(r: PartyResult | null, extra: Evidence[] = []): Evidence[] {
  if (!r?.ok) return extra;
  const ev: Evidence[] = [...extra];
  const paid = r.paid as { spendTx?: string; sequence?: string } | undefined;
  if (paid?.spendTx) ev.push({ label: "Gate payment (your credit)", tx: paid.spendTx, sequence: paid.sequence, topic: paid.sequence ? ONBOARD_TOPIC_ID : undefined });
  const seq = String(r.topicSequence ?? r.offerSequence ?? "");
  if (seq) ev.push({ label: "Main topic record", sequence: seq, topic: TOPIC_ID, tx: r.topicTx ? String(r.topicTx) : undefined });
  if (r.payoutTx) ev.push({ label: "Payout to the other wallet", tx: String(r.payoutTx) });
  return ev;
}

const btn = "min-h-11 border border-ink px-4 font-mono text-sm disabled:opacity-40";

export function BridgeTwoWallet() {
  const w = useUserWallet();
  const [seq, setSeq] = useState("");
  const [bond, setBond] = useState(1);
  const [windowSec, setWindowSec] = useState(300);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [result, setResult] = useState<PartyResult | null>(null);
  useEffect(() => setSeq(param("claim")), []);

  async function act(fn: () => Promise<PartyResult>) {
    setBusy(true);
    setResult(null);
    try {
      const r = await fn();
      setResult(r);
      setNote(r.detail);
      if (r.ok && r.topicSequence && !seq) setSeq(String(r.topicSequence));
      void w.refresh();
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }
  const acct = w.status?.accountId ?? "";
  const shareLink = result?.ok && result.claim && typeof window !== "undefined" ? `${window.location.origin}/bridge-fraud?mode=two&claim=${String(result.topicSequence)}` : "";

  return (
    <section className="mt-6 space-y-4 rounded border border-line bg-paper p-4" data-testid="two-wallet-bridge">
      <p className="font-serif text-lg">Two-wallet mode: a second real wallet is the challenger</p>
      <p className="text-sm text-ink/80">{PARTY_HONESTY}</p>
      <WalletBar w={w} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2 border border-line p-3">
          <p className="font-mono text-xs uppercase">Wallet A: claimer</p>
          <label className="block font-mono text-xs">
            Bond (QVUSD, 1–2)
            <input type="number" min={1} max={2} className="mt-1 w-full border border-line px-3 py-2" value={bond} disabled={busy} onChange={(e) => setBond(Math.min(2, Math.max(1, Number(e.target.value) || 1)))} />
          </label>
          <label className="block font-mono text-xs">
            Challenge window (s, 30–900)
            <input type="number" min={30} max={900} className="mt-1 w-full border border-line px-3 py-2" value={windowSec} disabled={busy} onChange={(e) => setWindowSec(Math.min(900, Math.max(30, Number(e.target.value) || 300)))} />
          </label>
          <button type="button" className={btn} disabled={busy || !w.ready} data-testid="party-claim" onClick={() => void act(() => bridgeClaim(w.evm, acct, { chain: "ethereum-sepolia", bond, windowSec }, setNote))}>
            Open claim (pays bond)
          </button>
          <button type="button" className={btn} disabled={busy || !w.ready || !seq} data-testid="party-finalize" onClick={() => void act(() => bridgeFinalize(w.evm, seq))}>
            Take bond back (after the window)
          </button>
        </div>
        <div className="space-y-2 border border-line p-3">
          <p className="font-mono text-xs uppercase">Wallet B: challenger</p>
          <label className="block font-mono text-xs">
            Claim number (main topic #)
            <input className="mt-1 w-full border border-line px-3 py-2" value={seq} disabled={busy} data-testid="party-claim-seq" onChange={(e) => setSeq(e.target.value.replace(/\D/g, ""))} />
          </label>
          <button type="button" className={btn} disabled={busy || !seq} onClick={() => void act(async () => { const r = await bridgeLoad(seq); return r.ok ? { ...r, detail: `Claim #${seq} by ${String((r.note as Record<string, unknown>).claimer)}: ${r.open ? `open until ${new Date(Number(r.closesAt) * 1000).toLocaleTimeString()}` : r.resolvedSequence ? `challenged at #${String(r.resolvedSequence)}` : r.finalizedSequence ? `finalized at #${String(r.finalizedSequence)}` : "window closed"}.` } : r; })}>
            Look up
          </button>
          <button type="button" className={btn} disabled={busy || !w.ready || !seq} data-testid="party-challenge" onClick={() => void act(() => bridgeChallenge(w.evm, acct, seq, setNote))}>
            Challenge with a fraud proof
          </button>
        </div>
      </div>
      {shareLink ? (
        <p className="break-all font-mono text-xs" data-testid="party-share">
          Send this to wallet B: <a className="underline" href={shareLink}>{shareLink}</a>
        </p>
      ) : null}
      {note ? <p className={`text-sm ${result && !result.ok ? "text-red-800" : ""}`} data-testid="party-note">{note}</p> : null}
      <EvidenceLinks items={evidenceOf(result)} />
    </section>
  );
}

export function RoyaltyTwoWallet() {
  const w = useUserWallet();
  const [cpSeq, setCpSeq] = useState("");
  const [cpHash, setCpHash] = useState("");
  const [beneficiary, setBeneficiary] = useState("");
  const [amount, setAmount] = useState(1);
  const [offerSeq, setOfferSeq] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [result, setResult] = useState<PartyResult | null>(null);
  useEffect(() => setOfferSeq(param("offer")), []);

  async function act(fn: () => Promise<PartyResult>) {
    setBusy(true);
    setResult(null);
    try {
      const r = await fn();
      setResult(r);
      setNote(r.detail);
      if (r.ok && r.checkpointHash) {
        setCpSeq(String(r.topicSequence));
        setCpHash(String(r.checkpointHash));
      }
      if (r.ok && r.offerSequence) setOfferSeq(String(r.offerSequence));
      void w.refresh();
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }
  const shareLink = result?.ok && result.offerSequence && typeof window !== "undefined" ? `${window.location.origin}/royalty-gate?mode=two&offer=${String(result.offerSequence)}` : "";

  return (
    <section className="mt-6 space-y-4 rounded border border-line bg-paper p-4" data-testid="two-wallet-royalty">
      <p className="font-serif text-lg">Two-wallet mode: a second real wallet receives the royalty</p>
      <p className="text-sm text-ink/80">{PARTY_HONESTY}</p>
      <WalletBar w={w} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2 border border-line p-3">
          <p className="font-mono text-xs uppercase">Wallet A: payer</p>
          <button type="button" className={btn} disabled={busy || !w.ready} data-testid="party-checkpoint" onClick={() => void act(() => royaltyCheckpoint(w.evm, 1))}>
            1. Anchor checkpoint
          </button>
          {cpSeq ? <p className="font-mono text-xs">Checkpoint #{cpSeq}</p> : null}
          <label className="block font-mono text-xs">
            Wallet B address (0x…)
            <input className="mt-1 w-full border border-line px-3 py-2" value={beneficiary} disabled={busy} data-testid="party-beneficiary" onChange={(e) => setBeneficiary(e.target.value.trim())} />
          </label>
          <label className="block font-mono text-xs">
            Royalty (QVUSD, 1–2)
            <input type="number" min={1} max={2} className="mt-1 w-full border border-line px-3 py-2" value={amount} disabled={busy} onChange={(e) => setAmount(Math.min(2, Math.max(1, Number(e.target.value) || 1)))} />
          </label>
          <button type="button" className={btn} disabled={busy || !w.ready || !cpSeq || !/^0x[0-9a-fA-F]{40}$/.test(beneficiary)} data-testid="party-offer" onClick={() => void act(() => royaltyOffer(w.evm, cpSeq, cpHash, beneficiary, amount, setNote))}>
            2. Pay royalty to wallet B
          </button>
        </div>
        <div className="space-y-2 border border-line p-3">
          <p className="font-mono text-xs uppercase">Wallet B: beneficiary</p>
          <label className="block font-mono text-xs">
            Offer number (main topic #)
            <input className="mt-1 w-full border border-line px-3 py-2" value={offerSeq} disabled={busy} data-testid="party-offer-seq" onChange={(e) => setOfferSeq(e.target.value.replace(/\D/g, ""))} />
          </label>
          <button type="button" className={btn} disabled={busy || !offerSeq} onClick={() => void act(async () => { const r = await royaltyLoadOffer(offerSeq); return r.ok ? { ...r, detail: `Offer #${offerSeq}: ${String((r.note as Record<string, unknown>).amount)} QVUSD from ${String((r.note as Record<string, unknown>).payer)} to ${String((r.note as Record<string, unknown>).beneficiary)}${r.collectedSequence ? `, collected at #${String(r.collectedSequence)}` : ", not collected yet"}.` } : r; })}>
            Look up
          </button>
          <button type="button" className={btn} disabled={busy || !w.ready || !offerSeq} data-testid="party-collect" onClick={() => void act(() => royaltyCollect(w.evm, offerSeq))}>
            3. Collect with my lattice key
          </button>
        </div>
      </div>
      {shareLink ? (
        <p className="break-all font-mono text-xs" data-testid="party-share">
          Send this to wallet B: <a className="underline" href={shareLink}>{shareLink}</a>
        </p>
      ) : null}
      {note ? <p className={`text-sm ${result && !result.ok ? "text-red-800" : ""}`} data-testid="party-note">{note}</p> : null}
      <EvidenceLinks items={evidenceOf(result)} />
    </section>
  );
}
