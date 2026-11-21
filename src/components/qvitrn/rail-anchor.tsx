import { useEffect, useState } from "react";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { readSeat, type RailResult, type Seat, SEATS } from "@/lib/rail/client";
import { submitSeatAnchor } from "@/lib/actionguard/seats/session-client";
import { ensureMidnightWatch, midnightAnchorGate, midnightWalletConnected, submitAnchorFromWallet } from "@/components/qvitrn/midnight-wallet";

function statementOf(kind: string, label: string, extra = "") {
  return bytesToHex(sha256(new TextEncoder().encode(["qvitrn/onchain@1", kind, label, extra].join("\n"))));
}

export function RailAnchor({ kind, label, statement }: { kind: string; label: string; statement?: string }) {
  const [seat, setSeat] = useState<Seat>(SEATS[0]);
  const [busy, setBusy] = useState("");
  const [walletOn, setWalletOn] = useState(false);
  const [anchorLine, setAnchorLine] = useState("");
  const [result, setResult] = useState<RailResult | null>(null);

  useEffect(() => {
    const sync = () => setSeat(readSeat());
    sync();
    window.addEventListener("qvitrn-seat", sync);
    const syncWallet = () => {
      setWalletOn(midnightWalletConnected());
      setAnchorLine(midnightAnchorGate().line);
    };
    ensureMidnightWatch();
    syncWallet();
    window.addEventListener("qvitrn-midnight-wallet", syncWallet);
    return () => {
      window.removeEventListener("qvitrn-seat", sync);
      window.removeEventListener("qvitrn-midnight-wallet", syncWallet);
    };
  }, []);

  async function submit(bound: string, tag: string): Promise<RailResult> {
    if (seat.chain === "midnight" && midnightWalletConnected()) {
      try {
        const sent = await submitAnchorFromWallet(bound);
        if (sent.ok && sent.tx) {
          return { ok: true, chain: "midnight", kind, seat: seat.id, digest: bound, detail: sent.detail || "Browser wallet authorized the Preview transfer. The transfer does not carry the statement. Other chains were not called.", tx: sent.tx, url: sent.url };
        }
      } catch {
        /* desk wallet next */
      }
    }
    const body = await submitSeatAnchor(seat.chain, { action: "anchor", kind, label: tag, digest: bound, amount: 1 }, true);
    return {
      ok: Boolean(body.ok && (body.tx || body.dryRun)),
      chain: seat.chain,
      kind,
      seat: seat.id,
      digest: bound,
      detail: body.detail || "The desk did not return a hash. Other chains were not called.",
      tx: body.tx,
      url: body.url,
    };
  }

  async function go(everything = false) {
    setBusy(everything ? "all" : "one");
    setResult(null);
    try {
      const given = (statement || "").trim().toLowerCase();
      const bound = /^[0-9a-f]{64}$/.test(given) ? given : statementOf(kind, label, everything ? "classic|both|hybrid" : String(Date.now()));
      const tag = everything ? `${label} · classic + both + hybrid` : label;
      setResult(await submit(bound, tag));
    } catch {
      setResult({ ok: false, chain: seat.chain, kind, seat: seat.id, digest: "", detail: "The desk could not reach the rail. Nothing was submitted." });
    } finally {
      setBusy("");
    }
  }

  const network = seat.chain === "midnight" ? "Midnight Preview" : seat.chain === "starknet" ? "Starknet Sepolia" : "Hedera testnet";
  return (
    <section className="rounded-md border border-line-dark p-3" data-testid={`rail-${kind}`}>
      <p className="font-mono text-[11px] tracking-widest text-copper uppercase">On-chain · {network}</p>
      <p className="mt-1 text-sm">
        {seat.chain === "midnight"
          ? "These buttons ask Midnight Preview only. One 1-unit tNIGHT self-transfer spends tNIGHT from the desk wallet. It does not carry the 32-byte statement and it does not check the signatures. A connected wallet is used first; otherwise the desk wallet is asked. Hedera and Starknet are not called on this seat. Compact commit(digest) is not this button."
          : `${seat.name} writes ${label} on ${network}. The desk account submits this. A link appears only after that network lists the transaction. Nothing here is mainnet.`}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-md bg-[#e85d04] px-3 font-mono text-xs text-[#1a0d09] disabled:opacity-50" disabled={!!busy} onClick={() => void go(false)} data-testid={`onchain-${kind}`}>
          {busy === "one" ? "Asking the chain…" : `On-chain ${label}`}
        </button>
        <button type="button" className="min-h-11 rounded-md border border-ink px-3 font-mono text-xs disabled:opacity-50" disabled={!!busy} onClick={() => void go(true)} data-testid={`onchain-all-${kind}`}>
          {busy === "all" ? "Asking the chain…" : "Anchor everything"}
        </button>
      </div>
      {seat.chain === "midnight" ? <p className="mt-2 text-sm" data-testid="midnight-anchor-gate">{anchorLine || (walletOn ? "Wallet connected. The desk wallet is the fallback." : "No browser wallet. The desk wallet is asked.")}</p> : null}
      {result ? (
        <p className="mt-2 break-all text-sm" data-testid={`onchain-result-${kind}`}>
          {result.detail}{" "}
          {result.ok && result.tx ? (
            <a className="underline" href={result.url || (result.chain === "midnight" ? `https://midnight-preview.subscan.io/extrinsic/0x${result.tx}` : result.url)} target="_blank" rel="noreferrer">{result.tx}</a>
          ) : "No transaction hash."}
          {result.digest ? ` Statement ${result.digest}.` : ""}
        </p>
      ) : null}
    </section>
  );
}
