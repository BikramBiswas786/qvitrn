import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useMemo, useState, useEffect } from "react";
import { generateMlDsa65, signMlDsa65 } from "@/lib/qvitrn/mldsa";
import { toHex } from "@/lib/qvitrn/bytes";
import { spendCanonical, spendMessageBytes, pkSha384Of } from "@/lib/qvitrn/guard";
import { TOKEN_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { QuickRun, useConnectedAccount } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/guard")({ component: function MidnightGated() {
    return <MidnightRoute kind="guard"><GuardPage /></MidnightRoute>;
  } });

type ApiErr = { ok: false; detail: string };

function GuardPage() {
  const [accountId, setAccountId] = useState("0.0.11360721");
  const [cageId, setCageId] = useState("");
  const [to, setTo] = useState("0.0.11360722");
  const [amount, setAmount] = useState(1);
  const [nonce, setNonce] = useState("guard" + Date.now().toString(36).slice(-6));
  const [registerSequence, setRegisterSequence] = useState("");
  const [pkHex, setPkHex] = useState("");
  const [secretKey, setSecretKey] = useState<Uint8Array | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(
    "Approve-before-spend: bind an ML-DSA-65 public key to a Hedera account (q-vitrn/guard@1). Optional quantum-clock path: PQ-signed commit → wait N seconds (Babbush 2026 on-spend race) → reveal + ScheduleCreate. Classical funds sit in a 2-of-2. Classical-only prepare is refused.",
  );
  const [receipt, setReceipt] = useState<string | null>(null);
  const connected = useConnectedAccount();
  useEffect(() => {
    // Autofill from the connected wallet (Quick run above or /start).
    if (connected) {
      setAccountId(connected);
    }
  }, [connected]);

  const expiry = useMemo(() => Math.floor(Date.now() / 1000) + 3600, [nonce]);

  function mintKey() {
    const keys = generateMlDsa65();
    setSecretKey(keys.secretKey);
    setPkHex(toHex(keys.publicKey));
    setNote(`Minted ML-DSA-65 key. pkSha384 ${pkSha384Of(toHex(keys.publicKey)).slice(0, 16)}… Secret stays in this tab.`);
    setReceipt(null);
  }

  async function register() {
    if (!pkHex) return;
    setBusy(true);
    setReceipt(null);
    try {
      const res = await fetch("/api/guard", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "register", accountId, pkHex, nonce: "reg" + nonce }),
      });
      const body = (await res.json()) as
        | {
            ok: true;
            topicSequence: string;
            topicTx: string;
            pkSha384: string;
            registrationId: string;
            detail: string;
          }
        | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setRegisterSequence(body.topicSequence);
      setNote(body.detail);
      setReceipt(
        [`register seq ${body.topicSequence}`, `topicTx ${body.topicTx}`, `pkSha384 ${body.pkSha384}`, `registrationId ${body.registrationId}`].join(
          "\n",
        ),
      );
    } catch {
      setNote("The register route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  async function prepareSpend() {
    if (!secretKey || !pkHex || !registerSequence) {
      setNote("Mint a key, register it, and set the cage id first.");
      return;
    }
    setBusy(true);
    setReceipt(null);
    try {
      const spend = {
        v: "q-vitrn/guard-spend@1" as const,
        accountId: cageId || accountId,
        to,
        amount,
        tokenId: TOKEN_ID,
        nonce,
        expiry,
      };
      const signatureHex = toHex(signMlDsa65(spendMessageBytes(spend), secretKey));
      const res = await fetch("/api/guard", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "prepare",
          registerSequence,
          pkHex,
          signatureHex,
          accountId: spend.accountId,
          to,
          amount,
          nonce,
          expiry,
          schedule: Boolean(cageId),
        }),
      });
      const body = (await res.json()) as
        | {
            ok: true;
            spendHash: string;
            topicSequence: string | null;
            topicTx: string | null;
            scheduleId: string | null;
            scheduleTx: string | null;
            detail: string;
          }
        | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setNote(body.detail);
      setReceipt(
        [
          `spendHash ${body.spendHash}`,
          body.topicSequence ? `receipt seq ${body.topicSequence}` : null,
          body.topicTx ? `topicTx ${body.topicTx}` : null,
          body.scheduleId ? `schedule ${body.scheduleId}` : null,
          body.scheduleTx ? `scheduleTx ${body.scheduleTx}` : null,
          `canonical:\n${spendCanonical(spend)}`,
        ]
          .filter(Boolean)
          .join("\n"),
      );
    } catch (err) {
      setNote(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  }

  async function classicalOnly() {
    setBusy(true);
    try {
      const res = await fetch("/api/guard", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "prepare", classicalOnly: true }),
      });
      const body = (await res.json()) as ApiErr;
      setNote(body.detail || "Classical-only refused.");
    } catch {
      setNote("The prepare route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-16">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Innovation</p>
        <h1 className="mt-2 font-serif text-4xl">PQ spend guard</h1>
        <QuickRun ids={["guard"]} />
        <p className="mt-3 text-sm leading-6">
          Approve-before-spend with ML-DSA-65. Domain {TOPIC_ID} messages use q-vitrn/guard@1 and q-vitrn/guard-spend@1. See{" "}
          <Link to="/stages" className="underline">
            stages
          </Link>{" "}
          and docs/qvitrn/PQ-GUARD.md.
        </p>
      </header>

      <section className="flex flex-col gap-3 border border-line p-4">
        <button
          type="button"
          className="min-h-11 border border-ink bg-ink px-4 font-mono text-sm text-paper disabled:opacity-50"
          onClick={mintKey}
          disabled={busy}
        >
          Mint ML-DSA-65 key
        </button>
        <label className="font-mono text-xs">
          Bound Hedera account
          <input
            className="mt-1 w-full border border-line px-3 py-2 font-mono text-sm"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value.trim())}
          />
        </label>
        <button
          type="button"
          className="min-h-11 border border-ink px-4 font-mono text-sm disabled:opacity-50"
          onClick={register}
          disabled={busy || !pkHex}
        >
          Register on topic
        </button>
        {registerSequence ? <p className="font-mono text-xs">register sequence {registerSequence}</p> : null}
        <label className="font-mono text-xs">
          Guarded cage (2-of-2)
          <input
            className="mt-1 w-full border border-line px-3 py-2 font-mono text-sm"
            value={cageId}
            onChange={(e) => setCageId(e.target.value.trim())}
            placeholder="0.0.…"
          />
        </label>
        <label className="font-mono text-xs">
          Pay to
          <input
            className="mt-1 w-full border border-line px-3 py-2 font-mono text-sm"
            value={to}
            onChange={(e) => setTo(e.target.value.trim())}
          />
        </label>
        <label className="font-mono text-xs">
          Amount (QVUSD)
          <input
            type="number"
            min={1}
            max={2}
            className="mt-1 w-full border border-line px-3 py-2 font-mono text-sm"
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
          />
        </label>
        <button
          type="button"
          className="min-h-11 border border-ink bg-ink px-4 font-mono text-sm text-paper disabled:opacity-50"
          onClick={prepareSpend}
          disabled={busy || !pkHex || !registerSequence}
        >
          Sign spend + prepare{cageId ? " (schedule)" : " (verify only)"}
        </button>
        <button
          type="button"
          className="min-h-11 border border-line px-4 font-mono text-sm disabled:opacity-50"
          onClick={classicalOnly}
          disabled={busy}
        >
          Try classical-only (must fail)
        </button>
      </section>

      <p className="text-sm leading-6 whitespace-pre-wrap">{note}</p>
      {receipt ? (
        <pre className="overflow-x-auto border border-line bg-paper p-3 font-mono text-xs whitespace-pre-wrap">{receipt}</pre>
      ) : null}
    </main>
  );
}
