import { CUSTODY_PACK_MODES, CUSTODY_SEAL_HONESTY, type CustodyPackMode } from "@/lib/qvitrn/custody";
import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useState, useEffect } from "react";
import { CUSTODY_TOPIC_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { CUSTODY_HONESTY } from "@/lib/qvitrn/custody";
import { QuickRun, useConnectedAccount } from "@/components/qvitrn/quick-run";
import { ProductStrip } from "@/components/qvitrn/product-strip";
import { FileVault } from "@/components/qvitrn/file-vault";

export const Route = createFileRoute("/custody")({ component: function MidnightGated() {
    return <MidnightRoute kind="custody"><CustodyPage /></MidnightRoute>;
  } });

function CustodyPage() {
  const [assetAccountId, setAssetAccountId] = useState("0.0.11361624");
  const [sequencesJson, setSequencesJson] = useState(
    JSON.stringify(
      [
        { topicId: TOPIC_ID, sequence: 70, v: "q-vitrn/tthreshold-anchor@1" },
        { topicId: TOPIC_ID, sequence: 67, v: "q-vitrn/tthreshold-round@1" },
      ],
      null,
      2,
    ),
  );
  const [custodyMode, setCustodyMode] = useState<CustodyPackMode>("plain-root");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(CUSTODY_HONESTY);
  const [receipt, setReceipt] = useState<string | null>(null);
  const connected = useConnectedAccount();
  useEffect(() => {
    // Autofill from the connected wallet (Quick run above or /start).
    if (connected) {
      setAssetAccountId(connected);
    }
  }, [connected]);

  async function buildAndAnchor() {
    setBusy(true);
    setReceipt(null);
    try {
      const sequences = JSON.parse(sequencesJson);
      const res = await fetch("/api/custody", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "anchor",
          assetAccountId,
          policy: { kind: "threshold-or-guarded", note: "desk pack" },
          sequences,
          threshold: { level: 65, t: 2, n: 3, pkHexPrefix: "desk", active: [0, 1] },
          label: "desk-held test key",
        }),
      });
      const body = await res.json();
      setReceipt(JSON.stringify(body, null, 2));
      setNote(body.ok ? String(body.detail) : String(body.detail ?? "failed"));
    } catch (err) {
      setNote(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">I3 · Evidence packs</p>
      <h1 className="mt-2 font-serif text-4xl">Custody auditor pack</h1>
      <ProductStrip
        line="Custody · per pack"
        price="One pack is one topic message. Test credit pays the desk fee. There is no dollar invoice."
        settles="The pack names sequences already on a topic. It does not move the asset. A release still needs the threshold or guard rule on that other page."
        limit="The Hedera account is still a classical key. Put the deal file in the vault if the document itself must stay sealed when this site is gone. A lattice signature does not open a vault."
        links={[
          { to: "/vault", label: "Seal the deal file" },
          { to: "/tthreshold", label: "Threshold" },
          { to: "/escrow", label: "Escrow" },
          { to: "/products", label: "Products" },
        ]}
      />
      <QuickRun ids={["custody"]} />
      <label className="mt-4 block font-mono text-xs">
        Pack mode (additive)
        <select className="mt-1 w-full border border-line bg-paper px-3 py-2" value={custodyMode} onChange={(e) => setCustodyMode(e.target.value as CustodyPackMode)}>
          {CUSTODY_PACK_MODES.map((m) => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
        </select>
      </label>
      {custodyMode === "mlkem768-sealed" ? <p className="font-mono text-[11px] text-muted">{CUSTODY_SEAL_HONESTY}</p> : null}
      <p className="mt-4 text-lg leading-relaxed text-ink/90">{CUSTODY_HONESTY}</p>
      <p className="mt-2 font-mono text-xs text-muted">
        Primary topic {TOPIC_ID} · custody topic {CUSTODY_TOPIC_ID} · Relayer{" "}
        <Link to="/tthreshold">/tthreshold</Link> · bonded guard <Link to="/guard">/guard</Link>
      </p>

      <section className="mt-8 space-y-4 rounded border border-line bg-paper p-4">
        <label className="block font-mono text-xs">
          Asset account
          <input
            className="mt-1 w-full rounded border border-line p-2"
            value={assetAccountId}
            onChange={(e) => setAssetAccountId(e.target.value)}
          />
        </label>
        <label className="block font-mono text-xs">
          Sequence refs (JSON)
          <textarea
            className="mt-1 w-full rounded border border-line p-2 font-mono text-xs"
            rows={8}
            value={sequencesJson}
            onChange={(e) => setSequencesJson(e.target.value)}
          />
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={buildAndAnchor}
          className="rounded bg-ink px-4 py-2 font-mono text-sm text-paper disabled:opacity-50"
        >
          Build + anchor pack root
        </button>
        {receipt ? <pre className="overflow-x-auto rounded bg-ink/5 p-3 font-mono text-xs">{receipt}</pre> : null}
      </section>
      <p className="mt-6 font-mono text-xs text-muted">{note}</p>
      <FileVault line="Custody · the deal file" />
    </main>
  );
}
