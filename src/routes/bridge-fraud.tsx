import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useState } from "react";
import { BRIDGE_FRAUD_HONESTY, type BridgeFraudClaim } from "@/lib/qvitrn/bridge-fraud";
import { TOPIC_ID, TOKEN_ID } from "@/lib/qvitrn/constants";
import { DESK_WALLETS, MIRROR_SEQ, MIRROR_TX, type DeskWallet } from "@/lib/qvitrn/desk-wallets";
import { DeskWalletPicker } from "@/components/qvitrn/desk-wallet-picker";
import { QuickRun } from "@/components/qvitrn/quick-run";
import { BridgeTwoWallet } from "@/components/qvitrn/two-wallet";
import { PartyMode } from "@/components/qvitrn/party-mode";

export const Route = createFileRoute("/bridge-fraud")({ component: function MidnightGated() {
    return <MidnightRoute kind="bridge-fraud"><BridgeFraudPage /></MidnightRoute>;
  } });

type ApiErr = { ok: false; detail: string };

function BridgeFraudPage() {
  const [wallet, setWallet] = useState<DeskWallet>(DESK_WALLETS.find((w) => w.fresh) ?? DESK_WALLETS[0]);
  const [chain, setChain] = useState<"ethereum-sepolia" | "bitcoin-testnet">("ethereum-sepolia");
  const [bondAmount, setBondAmount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(BRIDGE_FRAUD_HONESTY);
  const [claim, setClaim] = useState<BridgeFraudClaim | null>(null);
  const [claimHash, setClaimHash] = useState("");
  const [claimSequence, setClaimSequence] = useState("");
  const [claimTx, setClaimTx] = useState("");
  const [resolveSequence, setResolveSequence] = useState("");
  const [resolveTx, setResolveTx] = useState("");
  const [payoutTx, setPayoutTx] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);

  async function runClaim() {
    setBusy(true);
    setNote("Opening optimistic claim…");
    setReceipt(null);
    try {
      const res = await fetch("/api/bridge-fraud", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "desk-claim",
          walletId: wallet.id,
          signerType: wallet.signerType,
          chain,
          bondAmount,
        }),
      });
      const body = (await res.json()) as
        | {
            ok: true;
            claim: BridgeFraudClaim;
            claimHash: string;
            topicSequence: string;
            topicTx: string;
            signerType: string;
            detail: string;
          }
        | ApiErr;
      if (!body.ok) {
        setNote(`Claim failed: ${body.detail}`);
        return;
      }
      setClaim(body.claim);
      setClaimHash(body.claimHash);
      setClaimSequence(body.topicSequence);
      setClaimTx(body.topicTx);
      setNote(body.detail);
      setReceipt(
        [
          `claim seq ${body.topicSequence}`,
          `claimHash ${body.claimHash}`,
          `topicTx ${body.topicTx}`,
          `signerType ${body.signerType}`,
          `challenger wallet ${wallet.id} ${wallet.accountId}`,
        ].join("\n"),
      );
    } catch (err) {
      setNote(`Claim request failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function runChallenge() {
    if (!claim) {
      setNote("Open a claim first, then challenge.");
      return;
    }
    setBusy(true);
    setNote("Submitting fraud challenge…");
    try {
      const res = await fetch("/api/bridge-fraud", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "desk-challenge",
          walletId: wallet.id,
          signerType: wallet.signerType,
          claim,
          challengerAccountId: wallet.accountId,
        }),
      });
      const body = (await res.json()) as
        | {
            ok: true;
            topicSequence: string;
            topicTx: string;
            payoutTx: string | null;
            signerType: string;
            detail: string;
          }
        | ApiErr;
      if (!body.ok) {
        setNote(`Challenge failed: ${body.detail}`);
        return;
      }
      setResolveSequence(body.topicSequence);
      setResolveTx(body.topicTx);
      setPayoutTx(body.payoutTx ?? "");
      setNote(body.detail);
      setReceipt(
        [
          `resolve seq ${body.topicSequence}`,
          `resolveTx ${body.topicTx}`,
          `payoutTx ${body.payoutTx ?? "none"}`,
          `claimHash ${claimHash}`,
          `signerType ${body.signerType}`,
          `challenger ${wallet.accountId}`,
        ].join("\n"),
      );
    } catch (err) {
      setNote(`Challenge request failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <p className="font-mono text-xs uppercase tracking-widest text-muted">I5 research prototype</p>
      <h1 className="mt-2 font-serif text-4xl">Optimistic bridge fraud challenge</h1>
      <QuickRun ids={["bridge"]} />
      <PartyMode role="challenger">
        <BridgeTwoWallet />
      </PartyMode>
      <p className="mt-4 text-sm leading-relaxed text-ink/80">{BRIDGE_FRAUD_HONESTY}</p>
      <p className="mt-2 font-mono text-xs text-muted">
        Topic {TOPIC_ID} · token {TOKEN_ID}. Mode <code>optimistic-fraud</code> (additive). No real TVL.
      </p>
      <div className="mt-6 border border-amber-700/40 bg-amber-50 p-4 font-mono text-xs text-amber-950">
        Step 1: pick a desk wallet (challenger) → Claim. Step 2: Challenge with a conflicting block hash. A tiny bond
        pays out to the challenger when the fraud proof verifies.
      </div>

      <section className="mt-8 space-y-4 rounded border border-line bg-paper p-4">
        <DeskWalletPicker value={wallet.id} onChange={setWallet} disabled={busy} />
        <label className="block font-mono text-xs">
          Source chain
          <select
            className="mt-1 w-full border border-line bg-paper px-3 py-2"
            value={chain}
            disabled={busy}
            onChange={(e) => setChain(e.target.value as typeof chain)}
          >
            <option value="ethereum-sepolia">ethereum-sepolia</option>
            <option value="bitcoin-testnet">bitcoin-testnet</option>
          </select>
        </label>
        <label className="block font-mono text-xs">
          Bond amount (QVUSD, 1–2)
          <input
            type="number"
            min={1}
            max={2}
            className="mt-1 w-full border border-line px-3 py-2"
            value={bondAmount}
            disabled={busy}
            onChange={(e) => setBondAmount(Math.min(2, Math.max(1, Number(e.target.value) || 1)))}
          />
        </label>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runClaim()}
            className="min-h-11 border border-ink bg-ink px-4 font-mono text-sm text-paper disabled:opacity-40"
          >
            {busy ? "Working…" : "1. Claim"}
          </button>
          <button
            type="button"
            disabled={busy || !claim}
            onClick={() => void runChallenge()}
            className="min-h-11 border border-ink px-4 font-mono text-sm disabled:opacity-40"
          >
            {busy ? "Working…" : "2. Challenge"}
          </button>
        </div>
      </section>

      <p
        className={`mt-4 text-sm leading-6 ${
          note.startsWith("Claim failed") || note.startsWith("Challenge failed") || note.includes("failed")
            ? "text-red-800"
            : ""
        }`}
      >
        {note}
      </p>

      {(claimSequence || resolveSequence) && (
        <section className="mt-6 space-y-2 rounded border border-line bg-paper p-4 font-mono text-xs">
          <p className="font-serif text-lg">Live results</p>
          {claimSequence ? (
            <p>
              Claim seq{" "}
              <a className="underline" href={MIRROR_SEQ(claimSequence)} target="_blank" rel="noreferrer">
                {claimSequence}
              </a>
              {claimTx ? (
                <>
                  {" "}
                  · tx{" "}
                  <a className="underline" href={MIRROR_TX(claimTx)} target="_blank" rel="noreferrer">
                    {claimTx}
                  </a>
                </>
              ) : null}
            </p>
          ) : null}
          {claimHash ? <p className="break-all">claimHash {claimHash}</p> : null}
          {resolveSequence ? (
            <p>
              Resolve seq{" "}
              <a className="underline" href={MIRROR_SEQ(resolveSequence)} target="_blank" rel="noreferrer">
                {resolveSequence}
              </a>
              {resolveTx ? (
                <>
                  {" "}
                  · tx{" "}
                  <a className="underline" href={MIRROR_TX(resolveTx)} target="_blank" rel="noreferrer">
                    {resolveTx}
                  </a>
                </>
              ) : null}
            </p>
          ) : null}
          {payoutTx ? (
            <p>
              Payout{" "}
              <a className="underline" href={MIRROR_TX(payoutTx)} target="_blank" rel="noreferrer">
                {payoutTx}
              </a>
            </p>
          ) : null}
          <p>
            Mirror topic{" "}
            <a className="underline" href={`https://hashscan.io/testnet/topic/${TOPIC_ID}`} target="_blank" rel="noreferrer">
              {TOPIC_ID}
            </a>
          </p>
        </section>
      )}

      {receipt ? <pre className="mt-4 overflow-x-auto rounded bg-ink/5 p-3 font-mono text-xs">{receipt}</pre> : null}

      <p className="mt-8 text-sm text-muted">
        See also <Link to="/royalty-gate">/royalty-gate</Link> · <Link to="/attest">/attest</Link> ·{" "}
        <Link to="/stages">/stages</Link>
      </p>
    </main>
  );
}
