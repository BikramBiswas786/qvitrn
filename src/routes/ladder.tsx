import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useMemo, useState, useEffect } from "react";
import { TOKEN_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { LADDER_DEFAULT_THRESHOLD, LADDER_HONESTY, chooseRung, paymentMessageBytes, policyIdOf, type LadderRung } from "@/lib/qvitrn/ladder";
import { generateMlDsa44, generateMlDsa65, signMlDsa44 } from "@/lib/qvitrn/mldsa";
import { toHex } from "@/lib/qvitrn/bytes";
import { QuickRun, useConnectedAccount } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/ladder")({ component: function MidnightGated() {
    return <MidnightRoute kind="ladder"><LadderPage /></MidnightRoute>;
  } });

type ApiErr = { ok: false; detail: string };

function LadderPage() {
  const [thresholdAmount, setThresholdAmount] = useState(LADDER_DEFAULT_THRESHOLD);
  const [amount, setAmount] = useState(1);
  const [sk44, setSk44] = useState<Uint8Array | null>(null);
  const [pk44Hex, setPk44Hex] = useState("");
  const [pk65Hex, setPk65Hex] = useState("");
  const [policyId, setPolicyId] = useState("");
  const [cageId, setCageId] = useState("");
  const [beneficiary, setBeneficiary] = useState("0.0.11360721");
  const [nonce, setNonce] = useState("lad0001");
  const [signatureHex, setSignatureHex] = useState("");
  const [roundsJson, setRoundsJson] = useState("");
  const [activeCsv, setActiveCsv] = useState("0,1");
  const [mode, setMode] = useState<"rung-policy" | "rung-policy-w11">("rung-policy");
  const [authMode, setAuthMode] = useState<"threshold-mldsa" | "hybrid-mldsa65-slh128f" | "falcon-512" | "falcon-1024" | "hybrid-falcon512-slh128f" | "hybrid-falcon512-mldsa65">("threshold-mldsa");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(LADDER_HONESTY);
  const [receipt, setReceipt] = useState<string | null>(null);
  const connected = useConnectedAccount();
  useEffect(() => {
    // Autofill from the connected wallet (Quick run above or /start).
    if (connected) {
      setBeneficiary(connected);
    }
  }, [connected]);
  useEffect(() => {
    // The shared test cage (0.0.11357853); a fresh user does not need to know it.
    setCageId((prev) => prev || "0.0.11357853");
  }, []);

  const shownRung: LadderRung = useMemo(
    () => chooseRung(Number.isFinite(amount) ? amount : 0, thresholdAmount),
    [amount, thresholdAmount],
  );

  async function register() {
    setBusy(true);
    setReceipt(null);
    try {
      const res = await fetch("/api/ladder", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "register",
          thresholdAmount,
          pk44Hex,
          pk65Hex,
          t: 2,
          n: 3,
          partyIds: ["alice", "bob", "carol"],
        }),
      });
      const body = (await res.json()) as { ok: true; policyId: string; honesty: string } | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setPolicyId(body.policyId);
      setNote(`Registered ${body.policyId}. ${body.honesty}`);
    } catch {
      setNote("The register route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  async function falconCover() {
    setBusy(true);
    setReceipt(null);
    try {
      const hybrid = authMode === "hybrid-falcon512-slh128f" || authMode === "hybrid-falcon512-mldsa65";
      const res = await fetch(hybrid ? "/api/falcon-hybrid-stamp" : "/api/ladder", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          hybrid
            ? { mode: authMode, page: "ladder", purpose: `ladder-ui-hybrid/${nonce || "desk"}` }
            : {
                op: "falcon-cover",
                mode: authMode === "falcon-1024" ? "falcon-1024" : "falcon-512",
                purpose: `ladder-ui/${nonce || "desk"}`,
              },
        ),
      });
      const body = (await res.json()) as Record<string, unknown> & { ok: boolean; detail?: string };
      if (!body.ok) {
        setNote(String(body.detail ?? "falcon-cover failed"));
        setReceipt(JSON.stringify(body, null, 2));
        return;
      }
      setReceipt(JSON.stringify(body, null, 2));
      setNote(String(body.detail ?? "falcon-cover ok"));
    } catch (err) {
      setNote(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  }

  /** Testnet keys made in this browser (never sent anywhere; labeled; lost when you clear the site data). */
  function generateKeys() {
    const k44 = generateMlDsa44();
    const k65 = generateMlDsa65();
    setPk44Hex(toHex(k44.publicKey));
    setPk65Hex(toHex(k65.publicKey));
    setSk44(k44.secretKey);
    try {
      localStorage.setItem("qvitrn.ladder.testnetKeys", JSON.stringify({ label: "Q-VITRN ladder testnet keys (this browser only)", pk44: toHex(k44.publicKey), sk44: toHex(k44.secretKey), at: new Date().toISOString() }));
    } catch {
      // private mode: keys live for this page only
    }
    setNote("Made a fresh ML-DSA-44 (fast rung) and ML-DSA-65 key in this browser. Now press Register policy, then Sign fast rung, then Release.");
  }

  function signFast() {
    if (!sk44) {
      setNote("Press Generate keys in this browser first (or paste a signature).");
      return;
    }
    const policy = { v: "q-vitrn/ladder-policy@1" as const, thresholdAmount, pk44Hex, pk65Hex, t: 2, n: 3, partyIds: ["alice", "bob", "carol"], tokenId: TOKEN_ID };
    const payment = { v: "q-vitrn/ladder@1" as const, policyId: policyIdOf(policy), cageId, beneficiary, amount, tokenId: TOKEN_ID, nonce, rung: "fast-44" as const };
    setSignatureHex(toHex(signMlDsa44(paymentMessageBytes(payment), sk44)));
    setNote(`Signed the ${amount} QVUSD fast-rung payment with ML-DSA-44 in this browser. Press Release.`);
  }

  async function release() {
    setBusy(true);
    setReceipt(null);
    try {
      const rounds = shownRung === "value-65" && roundsJson ? JSON.parse(roundsJson) : undefined;
      const active = shownRung === "value-65" ? activeCsv.split(",").map((s) => Number(s.trim())) : undefined;
      const res = await fetch("/api/ladder", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "release",
          policy: {
            thresholdAmount,
            pk44Hex,
            pk65Hex,
            t: 2,
            n: 3,
            partyIds: ["alice", "bob", "carol"],
            tokenId: TOKEN_ID,
          },
          cageId,
          beneficiary,
          amount,
          nonce,
          signatureHex,
          rung: shownRung,
          active,
          rounds,
          schedule: true,
          mode,
          authMode,
        }),
      });
      const body = (await res.json()) as Record<string, unknown> & { ok: boolean; detail?: string };
      if (!body.ok) {
        setNote(String(body.detail ?? "release failed"));
        setReceipt(JSON.stringify(body, null, 2));
        return;
      }
      setReceipt(JSON.stringify(body, null, 2));
      setNote(String(body.detail ?? "ok"));
    } catch (err) {
      setNote(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">I1 · Dual-parameter ladder</p>
      <h1 className="mt-2 font-serif text-4xl">Payment ladder</h1>
      <QuickRun ids={["ladder"]} />
      <p className="mt-4 text-lg leading-relaxed text-ink/90">{LADDER_HONESTY}</p>
      <label className="mt-4 block font-mono text-xs">
        Mode (additive — default keeps prior ladder)
        <select className="mt-1 w-full border border-line bg-paper px-3 py-2" value={mode} onChange={(e) => setMode(e.target.value as "rung-policy" | "rung-policy-w11")}>
          <option value="rung-policy">rung-policy (default)</option>
          <option value="rung-policy-w11">rung-policy-w11 (value-65 needs ML-DSA batch STARK)</option>
        </select>
      </label>
      <label className="mt-4 block font-mono text-xs">
        Value-rung auth (additive)
        <select className="mt-1 w-full border border-line bg-paper px-3 py-2" value={authMode} onChange={(e) => setAuthMode(e.target.value as typeof authMode)}>
          <option value="threshold-mldsa">threshold-mldsa (default)</option>
          <option value="hybrid-mldsa65-slh128f">hybrid-mldsa65-slh128f</option>
          <option value="falcon-512">falcon-512 (Round-3 padded — not FIPS 206)</option>
          <option value="falcon-1024">falcon-1024 (Round-3 padded — not FIPS 206)</option>
          <option value="hybrid-falcon512-slh128f">hybrid-falcon512-slh128f</option>
          <option value="hybrid-falcon512-mldsa65">hybrid-falcon512-mldsa65</option>
        </select>
      </label>
      {authMode === "falcon-512" || authMode === "falcon-1024" || authMode === "hybrid-falcon512-slh128f" || authMode === "hybrid-falcon512-mldsa65" ? (
        <p className="mt-2 font-mono text-[11px] text-muted">
          Falcon ladder cover is additive. Default threshold-mldsa unchanged. Desk can POST /api/ladder op=falcon-cover.
        </p>
      ) : null}
      <p className="mt-2 font-mono text-xs text-muted">
        Topic {TOPIC_ID} · token {TOKEN_ID} · threshold Relayer at <Link to="/tthreshold">/tthreshold</Link> · docs
        PAYMENT-LADDER.md
      </p>

      <section className="mt-8 space-y-4 rounded border border-line bg-paper p-4">
        <label className="block font-mono text-xs">
          Ladder threshold (QVUSD)
          <input
            type="number"
            className="mt-1 w-full rounded border border-line p-2"
            value={thresholdAmount}
            min={1}
            max={2}
            onChange={(e) => setThresholdAmount(Number(e.target.value))}
          />
        </label>
        <label className="block font-mono text-xs">
          Payment amount (QVUSD)
          <input
            type="number"
            className="mt-1 w-full rounded border border-line p-2"
            value={amount}
            min={1}
            max={2}
            onChange={(e) => setAmount(Number(e.target.value))}
          />
        </label>
        <p className="rounded bg-ink/5 p-3 font-mono text-sm">
          Selected rung: <strong>{shownRung}</strong>
          {shownRung === "fast-44"
            ? " — single ML-DSA-44 (latency)"
            : " — 2-of-3 threshold ML-DSA-65 + schedule (value)"}
        </p>
      </section>

      <section className="mt-6 space-y-4 rounded border border-line bg-paper p-4">
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={generateKeys} className="rounded border border-ink px-4 py-2 font-mono text-sm disabled:opacity-50">
            Generate keys in this browser
          </button>
          <button type="button" disabled={busy || !sk44} onClick={signFast} className="rounded border border-ink px-4 py-2 font-mono text-sm disabled:opacity-50">
            Sign fast rung (1 QVUSD)
          </button>
        </div>
        <label className="block font-mono text-xs">
          pk44Hex (ML-DSA-44)
          <textarea
            className="mt-1 w-full rounded border border-line p-2 font-mono text-xs"
            rows={3}
            value={pk44Hex}
            onChange={(e) => setPk44Hex(e.target.value)}
          />
        </label>
        <label className="block font-mono text-xs">
          pk65Hex (threshold ML-DSA-65)
          <textarea
            className="mt-1 w-full rounded border border-line p-2 font-mono text-xs"
            rows={3}
            value={pk65Hex}
            onChange={(e) => setPk65Hex(e.target.value)}
          />
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={register}
          className="rounded bg-ink px-4 py-2 font-mono text-sm text-paper disabled:opacity-50"
        >
          Register policy
        </button>
        {policyId ? <p className="font-mono text-xs break-all">policyId {policyId}</p> : null}
      </section>

      <section className="mt-6 space-y-4 rounded border border-line bg-paper p-4">
        <label className="block font-mono text-xs">
          cageId
          <input className="mt-1 w-full rounded border border-line p-2" value={cageId} onChange={(e) => setCageId(e.target.value)} />
        </label>
        <label className="block font-mono text-xs">
          beneficiary
          <input
            className="mt-1 w-full rounded border border-line p-2"
            value={beneficiary}
            onChange={(e) => setBeneficiary(e.target.value)}
          />
        </label>
        <label className="block font-mono text-xs">
          nonce
          <input className="mt-1 w-full rounded border border-line p-2" value={nonce} onChange={(e) => setNonce(e.target.value)} />
        </label>
        <label className="block font-mono text-xs">
          signatureHex
          <textarea
            className="mt-1 w-full rounded border border-line p-2 font-mono text-xs"
            rows={3}
            value={signatureHex}
            onChange={(e) => setSignatureHex(e.target.value)}
          />
        </label>
        {shownRung === "value-65" ? (
          <>
            <label className="block font-mono text-xs">
              rounds JSON
              <textarea
                className="mt-1 w-full rounded border border-line p-2 font-mono text-xs"
                rows={4}
                value={roundsJson}
                onChange={(e) => setRoundsJson(e.target.value)}
              />
            </label>
            <label className="block font-mono text-xs">
              active indices
              <input
                className="mt-1 w-full rounded border border-line p-2"
                value={activeCsv}
                onChange={(e) => setActiveCsv(e.target.value)}
              />
            </label>
          </>
        ) : null}
        <button
          type="button"
          disabled={busy}
          onClick={release}
          className="rounded bg-ink px-4 py-2 font-mono text-sm text-paper disabled:opacity-50"
        >
          Release ({shownRung})
        </button>
        {(authMode === "falcon-512" || authMode === "falcon-1024" || authMode === "hybrid-falcon512-slh128f" || authMode === "hybrid-falcon512-mldsa65") ? (
          <button
            type="button"
            disabled={busy}
            onClick={falconCover}
            className="ml-2 rounded border border-line px-4 py-2 font-mono text-sm disabled:opacity-50"
          >
            Anchor Falcon / hybrid cover
          </button>
        ) : null}
        {receipt ? <pre className="overflow-x-auto rounded bg-ink/5 p-3 font-mono text-xs">{receipt}</pre> : null}
      </section>

      <p className="mt-6 font-mono text-xs text-muted">{note}</p>
    </main>
  );
}
