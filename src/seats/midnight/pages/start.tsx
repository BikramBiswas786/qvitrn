import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PreviewLimits } from "../binding";
import { epochSeal } from "@/lib/midnight/epoch.mjs";
import { MidnightWallet, ensureMidnightWatch, midnightAnchorGate, midnightWalletConnected, submitAnchorFromWallet } from "../wallet";

/** Person 1 services. Each one is a browser epoch over its own statement. */
const SERVICES: { id: string; name: string; page: string; what: string }[] = [
  { id: "stamp", name: "Stamp", page: "stamp", what: "Sign the text in this browser with both families. A Preview transfer spends tNIGHT and does not carry the digest." },
  { id: "desk", name: "Desk circuit", page: "desk", what: "Seal the circuit note with a fresh epoch. This page does not claim any special hardware." },
  { id: "batch", name: "Batch", page: "batch", what: "Fold the lines into one statement. Both signatures have to verify." },
  { id: "rollup", name: "Rollup", page: "rollup", what: "Seal the root and the membership line together. No token is posted." },
  { id: "job", name: "Job", page: "job", what: "Seal the prompt, model, and output hash. The output bytes stay here." },
  { id: "relay", name: "Relay", page: "relay", what: "Seal a note for another desk. Person 1 does not send a balance." },
  { id: "escrow", name: "Escrow", page: "escrow", what: "Seal the holder line and the worker line. This does not move value." },
  { id: "tescrow", name: "Threshold escrow", page: "tescrow", what: "Seal the three signer names. One changed name fails both checks." },
  { id: "tthreshold", name: "T-threshold", page: "tthreshold", what: "Seal the research note. This cut is not a FIPS 204 threshold signature." },
  { id: "ladder", name: "Ladder", page: "ladder", what: "Seal the rung list. There is no payout on this seat." },
  { id: "custody", name: "Custody pack", page: "custody", what: "Seal the auditor lines. The download is what gets recomputed." },
  { id: "migrate", name: "Migrate", page: "migrate", what: "The new lattice key is inside this cut. The secret is not in the download." },
  { id: "guard", name: "Guard", page: "guard", what: "The spend text has to pass ML-DSA-65 and SLH-DSA. One family is not enough." },
  { id: "jobbatch", name: "Job batch", page: "jobbatch", what: "Seal four job hashes as one statement. The split note is text, not a payout." },
  { id: "attest", name: "Header attest", page: "attest", what: "Seal a header digest you paste. This page does not fetch another chain." },
  { id: "auction2", name: "Sealed auction", page: "auction2", what: "Seal the bid text. A changed bid is a different epoch." },
  { id: "bridge", name: "Bridge fraud", page: "bridge-fraud", what: "Seal two header claims. A third claim needs a new cut. Nothing is slashed." },
  { id: "royalty", name: "Royalty gate", page: "royalty-gate", what: "Seal the checkpoint line and the royalty line together. There is no payout." },
  { id: "witness", name: "Witness", page: "segwit", what: "The witness is the two signatures in the download. Anyone can recheck them." },
  { id: "cage", name: "Lattice cage", page: "cage", what: "Seal the exit note. There is no admin key on this page." },
  { id: "check", name: "Check", page: "check", what: "Recheck a downloaded epoch file. No remote mirror is asked." },
  { id: "consume", name: "Consume", page: "consume", what: "Seal a digest as used. A second cut is a new epoch, not a balance." },
  { id: "fault", name: "Fault", page: "fault", what: "A line that was not in the set fails after you flip one chain byte." },
  { id: "offer", name: "Offer", page: "offer", what: "Seal the exact quote text. An edit is a different statement." },
];

type Run = { state: "idle" | "running" | "ok" | "fail"; detail?: string; sealJson?: string; anchor?: string; tx?: string; url?: string };

function download(name: string, text: string) {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function MidnightStartPage() {
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [walletOn, setWalletOn] = useState(false);
  const [anchorReady, setAnchorReady] = useState(false);
  const [anchorLine, setAnchorLine] = useState("");

  useEffect(() => {
    const syncWallet = () => {
      setWalletOn(midnightWalletConnected());
      const next = midnightAnchorGate();
      setAnchorReady(next.ready);
      setAnchorLine(next.line);
    };
    ensureMidnightWatch();
    syncWallet();
    window.addEventListener("qvitrn-midnight-wallet", syncWallet);
    return () => window.removeEventListener("qvitrn-midnight-wallet", syncWallet);
  }, []);

  async function cut(id: string, name: string, what: string) {
    setRuns((prev) => ({ ...prev, [id]: { state: "running", detail: "Cutting an epoch in this browser" } }));
    await new Promise((resolve) => setTimeout(resolve, 40));
    try {
      const { publicSeal } = epochSeal(`${name}\n${what}`);
      const ok = Boolean(publicSeal.mlDsa65.verified && publicSeal.slhDsaSha2_128s.verified && publicSeal.wots.verified);
      setRuns((prev) => ({
        ...prev,
        [id]: {
          state: ok ? "ok" : "fail",
          sealJson: JSON.stringify(publicSeal, null, 2),
          detail: ok
            ? "Cut in this browser. ML-DSA-65 verified. SLH-DSA-SHA2-128s verified. The hash chain verified. This is not a Preview transaction."
            : "The browser cut did not verify. Nothing was sent.",
        },
      }));
    } catch {
      setRuns((prev) => ({ ...prev, [id]: { state: "fail", detail: "The browser could not cut this epoch. Nothing was sent." } }));
    }
  }

  async function anchor(id: string) {
    let statement = "";
    try {
      statement = String(JSON.parse(runs[id]?.sealJson || "{}").statement || "").toLowerCase();
    } catch {
      statement = "";
    }
    if (!/^[0-9a-f]{64}$/.test(statement)) {
      setRuns((prev) => ({ ...prev, [id]: { ...(prev[id] ?? { state: "idle" }), anchor: "Cut the epoch first. The anchor is shown next to that 32-byte statement; the wallet transfer does not carry it. Nothing was submitted." } }));
      return;
    }
    setRuns((prev) => ({ ...prev, [id]: { ...(prev[id] ?? { state: "idle" }), anchor: "Asking the connected wallet" } }));
    try {
      const sent = await submitAnchorFromWallet(statement);
      setRuns((prev) => ({ ...prev, [id]: { ...(prev[id] ?? { state: "idle" }), anchor: sent.detail, tx: sent.tx, url: sent.url } }));
    } catch {
      setRuns((prev) => ({ ...prev, [id]: { ...(prev[id] ?? { state: "idle" }), anchor: "The wallet did not answer. Nothing was submitted." } }));
    }
  }

  const passed = Object.values(runs).filter((r) => r.state === "ok").length;
  const step = walletOn ? 3 : passed > 0 ? 2 : 1;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10" data-page="start">
      <PreviewLimits />
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Start here · Person 1 · Midnight Preview</p>
        <h1 className="mt-2 font-serif text-4xl">Cut a receipt in this browser. Compact binds it only after both signatures verify.</h1>
        <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
          <li className="border border-line px-3 py-2"><strong>What this page does.</strong> It cuts one epoch per service in this browser. A connected wallet can also send one native transfer.</li>
          <li className="border border-line px-3 py-2"><strong>What you need.</strong> Nothing for the cut. Lace or 1AM, Preview, and DUST only if you press Anchor.</li>
          <li className="border border-line px-3 py-2"><strong>What you get.</strong> A verified seal you can download. An explorer link only if you anchored and the indexer returned a hash.</li>
        </ul>
        <ol className="mt-4 grid gap-2 text-sm" data-testid="first-visit">
          <li className="border border-line px-3 py-2"><strong>1. Cut.</strong> Press Run. The browser signs with ML-DSA-65 and SLH-DSA-SHA2-128s. No wallet. Download the JSON.</li>
          <li className="border border-line px-3 py-2"><strong>2. Check.</strong> Open Verify and paste that JSON. Application verification and the Midnight binding are two separate lines. A fresh cut is not confirmed on Preview.</li>
          <li className="border border-line px-3 py-2"><strong>3. Your wallet, optional.</strong> Install Lace or 1AM on desktop Chrome or Edge, switch it to Midnight Preview, fund tNIGHT at the faucet, then press Connect. The key stays in the extension. This site never asks for the phrase.</li>
        </ol>
        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2" data-testid="midnight-paths">
          <Link className="border border-ink px-3 py-2 no-underline" to="/midnight/seal">Open Seal and cut an epoch</Link>
          <Link className="border border-line px-3 py-2 no-underline" to="/midnight/membership">Open the allowlist desk</Link>
        </div>
        <div className="mt-4"><MidnightWallet /></div>
        <ol className="mt-4 flex gap-2 font-mono text-xs">
          {["Run in this browser", "Keep the seal", "Optional Preview wallet"].map((label, i) => (
            <li key={label} className={`border px-2 py-1 ${step > i + 1 ? "border-ink bg-ink text-paper" : step === i + 1 ? "border-ink" : "border-line text-faint"}`}>
              {i + 1}. {label}
              {step > i + 1 ? " ✓" : ""}
            </li>
          ))}
        </ol>
      </header>

      <section className="flex flex-col gap-3 border border-line p-4">
        <h2 className="font-serif text-2xl">Run a service on Midnight Preview</h2>
        <p className="text-sm text-muted" data-testid="midnight-run-note">
          Each Run cuts one epoch in this browser and does not wait for Preview. Anchor stays off until DUST is above zero and the indexer answers. {anchorLine} Anchor needs Lace or 1AM on desktop Chrome or Edge. This page has no field for a seed or a recovery phrase. A phone, or a browser without that extension, cannot send the transfer.
        </p>
        <ul className="flex flex-col divide-y divide-line">
          {SERVICES.map((r) => {
            const run = runs[r.id] ?? { state: "idle" };
            const hasSeal = Boolean(run.sealJson);
            return (
              <li key={r.id} className="flex flex-col gap-1 py-3" data-recipe={r.id} data-state={run.state}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-serif text-lg">
                    {r.name} <span className="font-mono text-xs text-muted">Midnight Preview</span>
                  </span>
                  <span className="flex gap-2">
                    <a className="font-mono text-xs underline" href={`/midnight/${r.page}`}>full page</a>
                    <button type="button" className="border border-ink px-2 py-0.5 font-mono text-xs disabled:opacity-40" data-testid="service-run" disabled={run.state === "running"} onClick={() => void cut(r.id, r.name, r.what)}>
                      {run.state === "running" ? "Running…" : run.state === "ok" ? "Run again" : run.state === "fail" ? "Retry" : "Run"}
                    </button>
                    <button type="button" className="border border-line px-2 py-0.5 font-mono text-xs disabled:opacity-40" data-testid="service-anchor" disabled={!anchorReady || run.state === "running" || !hasSeal} title="Lace or 1AM on desktop Chrome or Edge only. No seed box. A phone cannot send this." onClick={() => void anchor(r.id)}>
                      Anchor
                    </button>
                  </span>
                </div>
                <p className="text-sm text-muted">{r.what}</p>
                {run.state === "running" ? <p className="font-mono text-xs">… {run.detail}</p> : null}
                {run.state === "ok" ? <p className="text-sm">✓ {run.detail}</p> : null}
                {run.state === "fail" ? <p className="text-sm text-red-700">✗ {run.detail}</p> : null}
                {run.sealJson ? (
                  <button type="button" className="w-fit border border-line px-2 py-1 font-mono text-xs" onClick={() => download(`${r.id}-epoch.json`, run.sealJson || "")}>
                    Download this seal
                  </button>
                ) : null}
                {run.anchor ? <p className="text-sm" data-testid="anchor-note">{run.anchor}</p> : null}
                {run.url && run.tx ? <a className="break-all font-mono text-xs underline" href={run.url} target="_blank" rel="noreferrer">{run.tx}</a> : null}
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted">Nothing on this seat is mainnet. The epoch above is a browser cut. A Preview transfer is optional and does not verify those signatures.</p>
      </section>
    </main>
  );
}
