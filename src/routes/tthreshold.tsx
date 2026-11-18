import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useState, useEffect } from "react";
import { TOKEN_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { TTHRESHOLD_HONESTY, type ThresholdLevel } from "@/lib/qvitrn/tthreshold";
import { QuickRun, useConnectedAccount } from "@/components/qvitrn/quick-run";
import { ProductStrip } from "@/components/qvitrn/product-strip";
import { FileVault } from "@/components/qvitrn/file-vault";

export const Route = createFileRoute("/tthreshold")({ component: function MidnightGated() {
    return <MidnightRoute kind="tthreshold"><TthresholdPage /></MidnightRoute>;
  } });

type ApiErr = { ok: false; detail: string };

function TthresholdPage() {
  const [authMode, setAuthMode] = useState<"threshold-mldsa" | "hybrid-mldsa65-slh128f">("threshold-mldsa");
  const [level, setLevel] = useState<ThresholdLevel>(65);
  const [pkHex, setPkHex] = useState("");
  const [policyId, setPolicyId] = useState("");
  const [cageId, setCageId] = useState("");
  const [beneficiary, setBeneficiary] = useState("0.0.11360721");
  const [amount, setAmount] = useState(1);
  const [nonce, setNonce] = useState("tth0001");
  const [signatureHex, setSignatureHex] = useState("");
  const [roundsJson, setRoundsJson] = useState("");
  const [activeCsv, setActiveCsv] = useState("0,1");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(TTHRESHOLD_HONESTY);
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

  const partyIds = ["alice", "bob", "carol"];

  async function register() {
    setBusy(true);
    setReceipt(null);
    try {
      const res = await fetch("/api/tthreshold", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "register", t: 2, n: 3, level, pkHex, partyIds }),
      });
      const body = (await res.json()) as { ok: true; policyId: string; honesty: string } | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setPolicyId(body.policyId);
      setNote(`Registered ${body.policyId} (ML-DSA-${level}). ${body.honesty}`);
    } catch {
      setNote("The register route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  async function release() {
    setBusy(true);
    setReceipt(null);
    try {
      const rounds = JSON.parse(roundsJson);
      const active = activeCsv.split(",").map((s) => Number(s.trim()));
      const res = await fetch("/api/tthreshold", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "release",
          policy: { t: 2, n: 3, level, pkHex, partyIds, tokenId: TOKEN_ID },
          cageId,
          beneficiary,
          amount,
          nonce,
          signatureHex,
          active,
          rounds,
          schedule: true,
          authMode,
        }),
      });
      const body = (await res.json()) as Record<string, unknown> & { ok: boolean; detail?: string };
      if (!body.ok) {
        setNote(String(body.detail ?? "release failed"));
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
      <p className="font-mono text-xs tracking-widest text-muted uppercase">Relayer-TSaaS</p>
      <h1 className="mt-2 font-serif text-4xl">Threshold ML-DSA</h1>
      <ProductStrip
        line="Threshold suite · per policy"
        price="Registering a policy is one topic message, paid in test credit. A later release is a separate message. No dollar invoice."
        settles="The browser holds the share. The server checks the lattice signature and writes the short note. It does not keep a share."
        limit="This is not an on-chain ML-DSA account. Hedera still spends with a classical key. The policy does not encrypt a file. Use the vault for the document."
        links={[
          { to: "/vault", label: "Seal the document" },
          { to: "/escrow", label: "Escrow" },
          { to: "/guard", label: "Guard" },
          { to: "/products", label: "Products" },
        ]}
      />
      <QuickRun ids={["tthreshold"]} />
      <label className="mt-4 block font-mono text-xs">
        Auth mode (additive — default threshold-mldsa)
        <select className="mt-1 w-full border border-line bg-paper px-3 py-2" value={authMode} onChange={(e) => setAuthMode(e.target.value as typeof authMode)}>
          <option value="threshold-mldsa">threshold-mldsa (default)</option>
          <option value="hybrid-mldsa65-slh128f">hybrid-mldsa65-slh128f (extra SLH cover)</option>
        </select>
      </label>
      <p className="mt-4 text-lg leading-relaxed text-ink/90">{TTHRESHOLD_HONESTY}</p>
      <p className="mt-2 text-sm">The Quick run on this page keeps every share in this browser tab. That is a demo. It is not a three-device ceremony, and it is not a production 2-of-3.</p>
      <p className="mt-2 font-mono text-xs text-muted">
        Topic {TOPIC_ID} · token {TOKEN_ID} · multi-sig MVP stays at <Link to="/tescrow">/tescrow</Link> (ML-DSA-65).
      </p>

      <section className="mt-8 space-y-4 rounded border border-line bg-paper p-4">
        <label className="block font-mono text-xs">
          Level (FIPS 204)
          <select
            className="mt-1 w-full rounded border border-line p-2"
            value={level}
            onChange={(e) => setLevel(Number(e.target.value) as ThresholdLevel)}
          >
            <option value={44}>ML-DSA-44</option>
            <option value={65}>ML-DSA-65 (default)</option>
            <option value={87}>ML-DSA-87</option>
          </select>
        </label>
        <label className="block font-mono text-xs">
          Joint public key (hex)
          <textarea
            className="mt-1 w-full rounded border border-line bg-surface p-2 font-mono text-xs"
            rows={3}
            value={pkHex}
            onChange={(e) => setPkHex(e.target.value.trim())}
            placeholder="from qvitrn-threshold-mldsa-go keygen --level 65"
          />
        </label>
        <button
          type="button"
          disabled={busy || !pkHex}
          onClick={() => void register()}
          className="rounded bg-ink px-4 py-2 font-mono text-sm text-paper disabled:opacity-40"
        >
          Register 2-of-3 policy
        </button>
        {policyId ? <p className="font-mono text-xs break-all">policyId {policyId}</p> : null}
      </section>

      <section className="mt-6 space-y-3 rounded border border-line bg-paper p-4">
        <label className="block font-mono text-xs">
          Cage
          <input className="mt-1 w-full rounded border border-line p-2" value={cageId} onChange={(e) => setCageId(e.target.value)} />
        </label>
        <label className="block font-mono text-xs">
          Beneficiary
          <input
            className="mt-1 w-full rounded border border-line p-2"
            value={beneficiary}
            onChange={(e) => setBeneficiary(e.target.value)}
          />
        </label>
        <label className="block font-mono text-xs">
          Amount
          <input
            type="number"
            className="mt-1 w-full rounded border border-line p-2"
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
          />
        </label>
        <label className="block font-mono text-xs">
          Nonce
          <input className="mt-1 w-full rounded border border-line p-2" value={nonce} onChange={(e) => setNonce(e.target.value)} />
        </label>
        <label className="block font-mono text-xs">
          Active party indices
          <input className="mt-1 w-full rounded border border-line p-2" value={activeCsv} onChange={(e) => setActiveCsv(e.target.value)} />
        </label>
        <label className="block font-mono text-xs">
          Threshold signature hex
          <textarea
            className="mt-1 w-full rounded border border-line p-2 font-mono text-xs"
            rows={3}
            value={signatureHex}
            onChange={(e) => setSignatureHex(e.target.value.trim())}
          />
        </label>
        <label className="block font-mono text-xs">
          Round transcripts JSON
          <textarea
            className="mt-1 w-full rounded border border-line p-2 font-mono text-xs"
            rows={5}
            value={roundsJson}
            onChange={(e) => setRoundsJson(e.target.value)}
          />
        </label>
        <button
          type="button"
          disabled={busy || !pkHex || !cageId || !signatureHex || !roundsJson}
          onClick={() => void release()}
          className="rounded bg-ink px-4 py-2 font-mono text-sm text-paper disabled:opacity-40"
        >
          Verify + ScheduleCreate
        </button>
      </section>

      <p className="mt-6 text-sm leading-relaxed">{note}</p>
      {receipt ? (
        <pre className="mt-4 overflow-x-auto rounded border border-line bg-surface p-3 font-mono text-xs">{receipt}</pre>
      ) : null}

      <p className="mt-8 font-mono text-xs text-muted">
        Helper: <code>scripts/bin/qvitrn-threshold-mldsa-go</code> (levels 44/65/87). Demo:{" "}
        <code>node scripts/tthreshold65-demo.mjs</code>. Check: <code>node scripts/verify.mjs tthreshold &lt;seq&gt;</code>.
      </p>
      <FileVault line="Threshold · the approval file" />
    </main>
  );
}
