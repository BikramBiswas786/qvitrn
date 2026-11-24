import { useEffect, useState } from "react";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { classifyAnchorResult } from "@/lib/midnight/anchor-status.mjs";
import { midnightStatementFor, sealOnMidnight, checkMidnightReceipt } from "@/lib/midnight/desk-client";
import { ensureMidnightWatch, midnightAnchorGate, midnightWalletConnected } from "./wallet";

type Phase = "idle" | "preparing" | "submitted" | "confirmed" | "failed-before-submit" | "outcome-unknown";
type Result = { ok: boolean; detail: string; tx?: string; url?: string; digest: string; phase: Phase; block?: number; address?: string };

function statementOf(kind: string, label: string, extra = "") {
  return bytesToHex(sha256(new TextEncoder().encode(["qvitrn/onchain@1", kind, label, extra].join("\n"))));
}

function slotKey(kind: string) {
  return `qv-midnight-rail:${kind}`;
}

/** Person 1 only. These buttons reach Midnight Preview and nothing else. One press does not retry. */
export function RailAnchor({ kind, label, statement }: { kind: string; label: string; statement?: string }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [walletOn, setWalletOn] = useState(false);
  const [anchorLine, setAnchorLine] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [savedNonce, setSavedNonce] = useState("");

  useEffect(() => {
    const syncWallet = () => {
      setWalletOn(midnightWalletConnected());
      setAnchorLine(midnightAnchorGate().line);
    };
    ensureMidnightWatch();
    syncWallet();
    const saved = readSlot(kind);
    if (saved?.phase === "outcome-unknown" || saved?.phase === "submitted") {
      setSavedNonce(saved.nonce || "");
      setPhase("outcome-unknown");
      setResult({ ok: false, phase: "outcome-unknown", digest: saved.statement || "", detail: "An earlier press did not return a receipt. Check that same request. It was not sent again." });
    } else if (saved?.phase === "confirmed" && saved.tx) {
      setPhase("confirmed");
      setResult({ ok: true, phase: "confirmed", digest: saved.statement || "", tx: saved.tx, url: saved.url, detail: "The last press was recorded. A new press is a different request." });
    }
    window.addEventListener("qvitrn-midnight-wallet", syncWallet);
    return () => window.removeEventListener("qvitrn-midnight-wallet", syncWallet);
  }, [kind]);

  async function go(everything = false) {
    if (phase === "preparing" || phase === "submitted" || phase === "outcome-unknown") return;
    const given = (statement || "").trim().toLowerCase();
    const bound = /^[0-9a-f]{64}$/.test(given) ? given : statementOf(kind, label, everything ? "classic|both|hybrid" : "one");
    const tag = everything ? `${label} · classic + both + hybrid` : label;
    const nonce = bytesToHex(randomBytes(16));
    setSavedNonce(nonce);
    const built = midnightStatementFor({ deskId: "public", kind: "public", label: tag.slice(0, 80), evidenceDigest: bound, nonce });
    if (!built.ok) {
      setPhase("failed-before-submit");
      setResult({ ok: false, phase: "failed-before-submit", digest: "", detail: built.detail });
      return;
    }
    setPhase("preparing");
    setResult({
      ok: false,
      phase: "preparing",
      digest: built.statement,
      detail: `Public fields only: label “${tag.slice(0, 80)}”, evidence ${bound}. Statement ${built.statement}. File bytes are not included. The desk pays. Not mainnet.`,
    });
    writeSlot(kind, { phase: "submitted", nonce, statement: built.statement, bound });
    setPhase("submitted");
    const sealed = await sealOnMidnight({ deskId: "public", kind: "public", label: tag.slice(0, 80), evidenceDigest: bound }, true, { nonce, timeoutMs: 180_000 });
    const next = classifyAnchorResult(sealed) as Phase;
    setPhase(next);
    const shown: Result = { ok: Boolean(sealed.ok && sealed.tx), phase: next, digest: sealed.statement || built.statement, tx: sealed.tx, url: sealed.url, block: sealed.block, address: sealed.address, detail: sealed.detail };
    setResult(shown);
    writeSlot(kind, { phase: next, nonce, statement: shown.digest, bound, tx: sealed.tx, url: sealed.url });
  }

  async function checkSaved() {
    if (!savedNonce) return;
    const found = await checkMidnightReceipt(savedNonce);
    if (found.ok && found.tx) {
      setPhase("confirmed");
      setResult({ ok: true, phase: "confirmed", digest: found.statement || result?.digest || "", tx: found.tx, url: found.url, block: found.block, address: found.address, detail: found.detail });
      writeSlot(kind, { phase: "confirmed", nonce: savedNonce, statement: found.statement, tx: found.tx, url: found.url });
      return;
    }
    setPhase("failed-before-submit");
    setResult({ ok: false, phase: "failed-before-submit", digest: result?.digest || "", detail: `${found.detail} You can press again. That is a new request, not a retry of a confirmed seal.` });
    writeSlot(kind, { phase: "failed-before-submit", nonce: savedNonce, statement: result?.digest || "" });
  }

  const locked = phase === "preparing" || phase === "submitted" || phase === "outcome-unknown";
  const oneLabel = phase === "preparing" ? "Preparing…" : phase === "submitted" ? "Submitted. Waiting for a receipt…" : phase === "outcome-unknown" ? "Outcome unknown" : `On-chain ${label}`;

  return (
    <section className="rounded-md border border-line-dark p-3" data-testid={`rail-${kind}`}>
      <p className="font-mono text-[11px] tracking-widest text-copper uppercase">On-chain · Midnight Preview · testnet</p>
      <p className="mt-1 text-sm">
        One press asks the Midnight desk to seal this digest. The desk signs a 32-byte statement and deploys a Preview contract. The contract stores the statement, not a file. The desk pays in test tokens. A browser wallet is not used. If the desk says nothing was submitted, press again. If a press does not return a receipt, check that same request before starting another.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-md bg-[#e85d04] px-3 font-mono text-xs text-[#1a0d09] disabled:opacity-50" disabled={locked} onClick={() => void go(false)} data-testid={`onchain-${kind}`}>
          {oneLabel}
        </button>
        <button type="button" className="min-h-11 rounded-md border border-ink px-3 font-mono text-xs disabled:opacity-50" disabled={locked} onClick={() => void go(true)} data-testid={`onchain-all-${kind}`}>
          {phase === "submitted" ? "Waiting…" : "Anchor everything"}
        </button>
        {phase === "outcome-unknown" ? (
          <button type="button" className="min-h-11 rounded-md border border-ink px-3 font-mono text-xs" onClick={() => void checkSaved()} data-testid={`onchain-check-${kind}`}>
            Check this request
          </button>
        ) : null}
      </div>
      <p className="mt-2 text-sm" data-testid="midnight-anchor-gate">"These buttons use the Midnight desk. A Lace or 1AM wallet is not required and is not used. The desk pays in test tokens."</p>
      {result ? (
        <p className="mt-2 break-all text-sm" data-testid={`onchain-result-${kind}`}>
          {result.phase === "confirmed" ? "Confirmed. " : result.phase === "failed-before-submit" ? "Not submitted. " : result.phase === "outcome-unknown" ? "Outcome unknown. " : result.phase === "preparing" ? "Preparing. " : "Submitted. "}
          {result.detail}{" "}
          {result.ok && result.tx ? (
            <a className="underline" href={result.url || `https://midnight-preview.subscan.io/extrinsic/0x${result.tx}`} target="_blank" rel="noreferrer">{result.tx}</a>
          ) : result.phase === "confirmed" ? "" : "No transaction hash."}
          {result.address ? ` Contract ${result.address}.` : ""}
          {result.block != null ? ` Block ${result.block}.` : ""}
          {result.phase === "confirmed" ? " Payer: the Midnight desk, in test tokens. Recorded: the statement only." : ""}
          {result.digest ? ` Statement ${result.digest}.` : ""}
        </p>
      ) : null}
    </section>
  );
}

function readSlot(kind: string): { phase?: string; statement?: string; tx?: string; url?: string; nonce?: string } | null {
  try {
    const raw = sessionStorage.getItem(slotKey(kind));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeSlot(kind: string, value: unknown) {
  try {
    sessionStorage.setItem(slotKey(kind), JSON.stringify(value));
  } catch {
    /* a private window may refuse storage; the press still does not retry */
  }
}
