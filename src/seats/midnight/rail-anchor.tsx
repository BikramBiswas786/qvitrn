import { useEffect, useState } from "react";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { sealOnMidnight } from "./rail";
import { ensureMidnightWatch, midnightAnchorGate, midnightWalletConnected } from "./wallet";

type Result = { ok: boolean; detail: string; tx?: string; url?: string; digest: string };

function statementOf(kind: string, label: string, extra = "") {
  return bytesToHex(sha256(new TextEncoder().encode(["qvitrn/onchain@1", kind, label, extra].join("\n"))));
}

/** Person 1 only. These buttons reach Midnight Preview and nothing else. */
export function RailAnchor({ kind, label, statement }: { kind: string; label: string; statement?: string }) {
  const [busy, setBusy] = useState("");
  const [walletOn, setWalletOn] = useState(false);
  const [anchorLine, setAnchorLine] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    const syncWallet = () => {
      setWalletOn(midnightWalletConnected());
      setAnchorLine(midnightAnchorGate().line);
    };
    ensureMidnightWatch();
    syncWallet();
    window.addEventListener("qvitrn-midnight-wallet", syncWallet);
    return () => window.removeEventListener("qvitrn-midnight-wallet", syncWallet);
  }, []);

  async function submit(bound: string, tag: string): Promise<Result> {
    // The Midnight desk binds this digest into a signed 32-byte statement inside the deploy. No wallet fallback.
    const sealed = await sealOnMidnight({ deskId: "public", kind: "public", label: tag.slice(0, 80), evidenceDigest: bound }, true);
    return { ok: sealed.ok, digest: sealed.statement || bound, detail: sealed.detail, tx: sealed.tx, url: sealed.url };
  }

  async function go(everything = false) {
    setBusy(everything ? "all" : "one");
    setResult(null);
    try {
      const given = (statement || "").trim().toLowerCase();
      const bound = /^[0-9a-f]{64}$/.test(given) ? given : statementOf(kind, label, everything ? "classic|both|hybrid" : String(Date.now()));
      setResult(await submit(bound, everything ? `${label} · classic + both + hybrid` : label));
    } catch {
      setResult({ ok: false, digest: "", detail: "The desk could not reach Midnight Preview. Nothing was submitted." });
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="rounded-md border border-line-dark p-3" data-testid={`rail-${kind}`}>
      <p className="font-mono text-[11px] tracking-widest text-copper uppercase">On-chain · Midnight Preview</p>
      <p className="mt-1 text-sm">
        One press asks the Midnight desk to seal this digest. The desk signs a 32-byte statement that binds it with ML-DSA-87 and SLH-DSA-SHA2-256f, then deploys a Preview contract whose state carries the statement and both signature digests. A browser wallet is not used here, and a failure is reported, not retried elsewhere.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-md bg-[#e85d04] px-3 font-mono text-xs text-[#1a0d09] disabled:opacity-50" disabled={!!busy} onClick={() => void go(false)} data-testid={`onchain-${kind}`}>
          {busy === "one" ? "Asking Midnight…" : `On-chain ${label}`}
        </button>
        <button type="button" className="min-h-11 rounded-md border border-ink px-3 font-mono text-xs disabled:opacity-50" disabled={!!busy} onClick={() => void go(true)} data-testid={`onchain-all-${kind}`}>
          {busy === "all" ? "Asking Midnight…" : "Anchor everything"}
        </button>
      </div>
      <p className="mt-2 text-sm" data-testid="midnight-anchor-gate">{walletOn ? "A browser wallet is connected, but these buttons use the Midnight desk so the statement is inside the transaction." : anchorLine || "The Midnight desk signs and deploys."}</p>
      {result ? (
        <p className="mt-2 break-all text-sm" data-testid={`onchain-result-${kind}`}>
          {result.detail}{" "}
          {result.ok && result.tx ? (
            <a className="underline" href={result.url || `https://midnight-preview.subscan.io/extrinsic/0x${result.tx}`} target="_blank" rel="noreferrer">{result.tx}</a>
          ) : "No transaction hash."}
          {result.digest ? ` Statement ${result.digest}.` : ""}
        </p>
      ) : null}
    </section>
  );
}
