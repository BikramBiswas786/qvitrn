import { useEffect, useState } from "react";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { anchorOnMidnight } from "./rail";
import { ensureMidnightWatch, midnightAnchorGate, midnightWalletConnected, submitAnchorFromWallet } from "./wallet";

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
    if (midnightWalletConnected()) {
      try {
        const sent = await submitAnchorFromWallet(bound);
        if (sent.ok && sent.tx) {
          return { ok: true, digest: bound, detail: sent.detail || "Your wallet authorized a Preview self-transfer. The transfer does not carry the statement.", tx: sent.tx, url: sent.url };
        }
      } catch {
        /* the desk wallet is next */
      }
    }
    const body = await anchorOnMidnight({ kind, label: tag, digest: bound }, true);
    return { ok: Boolean(body.ok && (body.tx || body.dryRun)), digest: bound, detail: body.detail || "The desk did not return a hash.", tx: body.tx, url: body.url };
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
        One press asks for a 1-unit tNIGHT self-transfer. It is a fee-paying transfer from your wallet or the desk wallet. It does not carry the 32-byte statement inside the transaction, and it does not check the signatures. The statement is shown beside the hash so you can match it to your download.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-md bg-[#e85d04] px-3 font-mono text-xs text-[#1a0d09] disabled:opacity-50" disabled={!!busy} onClick={() => void go(false)} data-testid={`onchain-${kind}`}>
          {busy === "one" ? "Asking Midnight…" : `On-chain ${label}`}
        </button>
        <button type="button" className="min-h-11 rounded-md border border-ink px-3 font-mono text-xs disabled:opacity-50" disabled={!!busy} onClick={() => void go(true)} data-testid={`onchain-all-${kind}`}>
          {busy === "all" ? "Asking Midnight…" : "Anchor everything"}
        </button>
      </div>
      <p className="mt-2 text-sm" data-testid="midnight-anchor-gate">{anchorLine || (walletOn ? "Wallet connected. The desk wallet is the fallback." : "No browser wallet. The desk wallet is asked.")}</p>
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
