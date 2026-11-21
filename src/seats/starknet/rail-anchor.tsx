import { useState } from "react";
import { anchorOnStarknet, type StarknetRailResult } from "./rail";
import { StarknetSessionBox } from "./session-box";

/** Person 2 only. These buttons reach Starknet Sepolia through /api/starknet/anchor and nothing else. */
export function StarknetAnchor({ kind, label, statement }: { kind: string; label: string; statement?: string }) {
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState<StarknetRailResult | null>(null);
  const ready = /^[0-9a-f]{64}$/.test((statement || "").toLowerCase());

  async function go(live: boolean) {
    if (!ready || !statement) return;
    setBusy(live ? "live" : "dry");
    setResult(null);
    try {
      setResult(await anchorOnStarknet({ kind, label, digest: statement.toLowerCase() }, live));
    } catch {
      setResult({ ok: false, chain: "starknet", digest: statement, detail: "The desk could not reach Starknet Sepolia. Nothing was submitted." });
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="rounded-md border border-line-dark p-3" data-testid={`rail-${kind}`}>
      <p className="font-mono text-[11px] tracking-widest text-copper uppercase">On-chain · Starknet Sepolia</p>
      <p className="mt-1 text-sm">
        This browser signs your 32-byte statement with its own ML-DSA-65 key and sends only the public key and the signature. The server verifies them, then the desk account writes the statement and a hash binding it to that signature as two readable Approval events on its Sepolia test rail. No token moves. The Sepolia transaction itself uses the desk's ordinary key. Not mainnet.
      </p>
      <StarknetSessionBox />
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
          {result.detail}{" "}
          {result.ok && result.tx ? <a className="underline" href={result.url} target="_blank" rel="noreferrer">{result.tx}</a> : result.ok ? "" : "No transaction hash."}
          {result.pq?.verified ? ` ML-DSA-65 verified, key ${result.pq.publicKeyFingerprint.slice(0, 16)}…, binding ${result.pq.binding.slice(0, 16)}….` : ""}
          {` Statement ${result.digest || statement}.`}
        </p>
      ) : null}
    </section>
  );
}
