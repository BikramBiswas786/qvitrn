import { useState } from "react";
import { anchorOnStarknet } from "./rail";

type Result = { ok: boolean; detail: string; tx?: string; url?: string; digest: string };

/** Person 2 only. These buttons reach Starknet Sepolia through the desk account and nothing else. */
export function StarknetAnchor({ kind, label, statement }: { kind: string; label: string; statement?: string }) {
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const ready = /^[0-9a-f]{64}$/.test((statement || "").toLowerCase());

  async function go(live: boolean) {
    if (!ready || !statement) return;
    setBusy(live ? "live" : "dry");
    setResult(null);
    try {
      const body = await anchorOnStarknet({ kind, label, digest: statement.toLowerCase() }, live);
      setResult({ ok: Boolean(body.ok), detail: body.detail, tx: body.tx, url: body.url, digest: statement });
    } catch {
      setResult({ ok: false, digest: statement, detail: "The desk could not reach Starknet Sepolia. Nothing was submitted." });
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="rounded-md border border-line-dark p-3" data-testid={`rail-${kind}`}>
      <p className="font-mono text-[11px] tracking-widest text-copper uppercase">On-chain · Starknet Sepolia</p>
      <p className="mt-1 text-sm">
        The desk account sends 1 raw unit of its own Sepolia test rail to an address derived from your statement, so anyone can recompute the link between the two. Your post-quantum signature stays in this browser; the Sepolia transaction itself is signed with the desk's ordinary key. Not mainnet.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-md border border-ink px-3 font-mono text-xs disabled:opacity-50" disabled={!ready || !!busy} onClick={() => void go(false)} data-testid={`dryrun-${kind}`}>
          {busy === "dry" ? "Checking…" : "Dry run"}
        </button>
        <button type="button" className="min-h-11 rounded-md bg-[#e85d04] px-3 font-mono text-xs text-[#1a0d09] disabled:opacity-50" disabled={!ready || !!busy} onClick={() => void go(true)} data-testid={`onchain-${kind}`}>
          {busy === "live" ? "Asking Sepolia…" : `Anchor on Sepolia`}
        </button>
      </div>
      {!ready ? <p className="mt-2 text-sm text-muted">Seal something first. The anchor binds that 32-byte statement.</p> : null}
      {result ? (
        <p className="mt-2 break-all text-sm" data-testid={`onchain-result-${kind}`}>
          {result.detail}
          {result.ok && result.tx ? <> <a className="underline" href={result.url} target="_blank" rel="noreferrer">{result.tx}</a></> : result.ok ? null : " No transaction hash."}
          {` Statement ${result.digest}.`}
        </p>
      ) : null}
    </section>
  );
}
