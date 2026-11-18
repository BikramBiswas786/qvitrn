import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useState } from "react";
import { ROYALTY_GATE_HONESTY, type RoyaltyCheckpoint } from "@/lib/qvitrn/royalty-gate";
import { TOPIC_ID, TOKEN_ID } from "@/lib/qvitrn/constants";
import { DESK_WALLETS, MIRROR_SEQ, MIRROR_TX, type DeskWallet } from "@/lib/qvitrn/desk-wallets";
import { DeskWalletPicker } from "@/components/qvitrn/desk-wallet-picker";
import { QuickRun } from "@/components/qvitrn/quick-run";
import { RoyaltyTwoWallet } from "@/components/qvitrn/two-wallet";
import { PartyMode } from "@/components/qvitrn/party-mode";

export const Route = createFileRoute("/royalty-gate")({ component: function MidnightGated() {
    return <MidnightRoute kind="royalty-gate"><RoyaltyGatePage /></MidnightRoute>;
  } });

type ApiErr = { ok: false; detail: string };

function RoyaltyGatePage() {
  const [wallet, setWallet] = useState<DeskWallet>(DESK_WALLETS.find((w) => w.fresh) ?? DESK_WALLETS[0]);
  const [epoch, setEpoch] = useState(1);
  const [amount, setAmount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(ROYALTY_GATE_HONESTY);
  const [checkpoint, setCheckpoint] = useState<RoyaltyCheckpoint | null>(null);
  const [checkpointSequence, setCheckpointSequence] = useState("");
  const [checkpointTx, setCheckpointTx] = useState("");
  const [paySequence, setPaySequence] = useState("");
  const [payTx, setPayTx] = useState("");
  const [transferTx, setTransferTx] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);

  async function runCheckpoint() {
    setBusy(true);
    setNote("Anchoring checkpoint…");
    setReceipt(null);
    try {
      const res = await fetch("/api/royalty-gate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "desk-checkpoint",
          walletId: wallet.id,
          signerType: wallet.signerType,
          epoch,
        }),
      });
      const body = (await res.json()) as
        | {
            ok: true;
            checkpoint: RoyaltyCheckpoint;
            checkpointHash: string;
            topicSequence: string;
            topicTx: string;
            signerType: string;
            detail: string;
          }
        | ApiErr;
      if (!body.ok) {
        setNote(`Checkpoint failed: ${body.detail}`);
        return;
      }
      setCheckpoint(body.checkpoint);
      setCheckpointSequence(body.topicSequence);
      setCheckpointTx(body.topicTx);
      setNote(body.detail);
      setReceipt(
        [
          `checkpoint seq ${body.topicSequence}`,
          `checkpointHash ${body.checkpointHash}`,
          `topicTx ${body.topicTx}`,
          `signerType ${body.signerType}`,
          `wallet ${wallet.id} ${wallet.accountId}`,
        ].join("\n"),
      );
    } catch (err) {
      setNote(`Checkpoint request failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function runPay() {
    if (!checkpoint || !checkpointSequence) {
      setNote("Run checkpoint first, then pay.");
      return;
    }
    setBusy(true);
    setNote("Paying royalty behind checkpoint…");
    try {
      const res = await fetch("/api/royalty-gate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "desk-pay",
          walletId: wallet.id,
          signerType: wallet.signerType,
          checkpoint,
          checkpointSequence,
          beneficiary: wallet.accountId,
          amount,
        }),
      });
      const body = (await res.json()) as
        | {
            ok: true;
            topicSequence: string;
            topicTx: string;
            transferTx: string;
            signerType: string;
            detail: string;
            amount: number;
            beneficiary: string;
          }
        | ApiErr;
      if (!body.ok) {
        setNote(`Pay failed: ${body.detail}`);
        return;
      }
      setPaySequence(body.topicSequence);
      setPayTx(body.topicTx);
      setTransferTx(body.transferTx);
      setNote(body.detail);
      setReceipt(
        [
          `pay seq ${body.topicSequence}`,
          `payTx ${body.topicTx}`,
          `transferTx ${body.transferTx}`,
          `amount ${body.amount} QVUSD → ${body.beneficiary}`,
          `signerType ${body.signerType}`,
          `checkpoint seq ${checkpointSequence}`,
        ].join("\n"),
      );
    } catch (err) {
      setNote(`Pay request failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <p className="font-mono text-xs uppercase tracking-widest text-muted">W13 research prototype</p>
      <h1 className="mt-2 font-serif text-4xl">Checkpoint-gated royalty</h1>
      <QuickRun ids={["royalty"]} />
      <PartyMode role="beneficiary">
        <RoyaltyTwoWallet />
      </PartyMode>
      <p className="mt-4 text-sm leading-relaxed text-ink/80">{ROYALTY_GATE_HONESTY}</p>
      <p className="mt-2 font-mono text-xs text-muted">
        Topic {TOPIC_ID} · token {TOKEN_ID}. Mode <code>checkpoint-gated</code> (additive). No real TVL.
      </p>
      <div className="mt-6 border border-amber-700/40 bg-amber-50 p-4 font-mono text-xs text-amber-950">
        Step 1: pick a desk wallet → Checkpoint. Step 2: Pay (1–2 QVUSD). ML-DSA-65 is minted on the server for each
        step; the wallet only receives QVUSD as beneficiary.
      </div>

      <section className="mt-8 space-y-4 rounded border border-line bg-paper p-4">
        <DeskWalletPicker value={wallet.id} onChange={setWallet} disabled={busy} />
        <label className="block font-mono text-xs">
          Epoch
          <input
            type="number"
            min={1}
            className="mt-1 w-full border border-line px-3 py-2"
            value={epoch}
            disabled={busy}
            onChange={(e) => setEpoch(Number(e.target.value) || 1)}
          />
        </label>
        <label className="block font-mono text-xs">
          Amount (QVUSD, 1–2)
          <input
            type="number"
            min={1}
            max={2}
            className="mt-1 w-full border border-line px-3 py-2"
            value={amount}
            disabled={busy}
            onChange={(e) => setAmount(Math.min(3, Math.max(1, Number(e.target.value) || 1)))}
          />
        </label>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runCheckpoint()}
            className="min-h-11 border border-ink bg-ink px-4 font-mono text-sm text-paper disabled:opacity-40"
          >
            {busy ? "Working…" : "1. Checkpoint"}
          </button>
          <button
            type="button"
            disabled={busy || !checkpointSequence}
            onClick={() => void runPay()}
            className="min-h-11 border border-ink px-4 font-mono text-sm disabled:opacity-40"
          >
            {busy ? "Working…" : "2. Pay royalty"}
          </button>
        </div>
      </section>

      <p className={`mt-4 text-sm leading-6 ${note.startsWith("Checkpoint failed") || note.startsWith("Pay failed") || note.includes("failed") ? "text-red-800" : ""}`}>
        {note}
      </p>

      {(checkpointSequence || paySequence) && (
        <section className="mt-6 space-y-2 rounded border border-line bg-paper p-4 font-mono text-xs">
          <p className="font-serif text-lg">Live results</p>
          {checkpointSequence ? (
            <p>
              Checkpoint seq{" "}
              <a className="underline" href={MIRROR_SEQ(checkpointSequence)} target="_blank" rel="noreferrer">
                {checkpointSequence}
              </a>
              {checkpointTx ? (
                <>
                  {" "}
                  · tx{" "}
                  <a className="underline" href={MIRROR_TX(checkpointTx)} target="_blank" rel="noreferrer">
                    {checkpointTx}
                  </a>
                </>
              ) : null}
            </p>
          ) : null}
          {paySequence ? (
            <p>
              Pay seq{" "}
              <a className="underline" href={MIRROR_SEQ(paySequence)} target="_blank" rel="noreferrer">
                {paySequence}
              </a>
              {payTx ? (
                <>
                  {" "}
                  · tx{" "}
                  <a className="underline" href={MIRROR_TX(payTx)} target="_blank" rel="noreferrer">
                    {payTx}
                  </a>
                </>
              ) : null}
            </p>
          ) : null}
          {transferTx ? (
            <p>
              Transfer{" "}
              <a className="underline" href={MIRROR_TX(transferTx)} target="_blank" rel="noreferrer">
                {transferTx}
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
        See also <Link to="/bridge-fraud">/bridge-fraud</Link> · <Link to="/stages">/stages</Link> ·{" "}
        <Link to="/jobbatch">/jobbatch</Link>
      </p>
    </main>
  );
}
