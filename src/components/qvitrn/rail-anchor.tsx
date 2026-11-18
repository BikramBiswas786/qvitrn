import { useEffect, useState } from "react";
import { postRail, readSeat, sha384Hex, type RailResult, type Seat, SEATS } from "@/lib/rail/client";

export function RailAnchor({ kind, label }: { kind: string; label: string }) {
  const [seat, setSeat] = useState<Seat>(SEATS[0]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RailResult | null>(null);

  useEffect(() => {
    const sync = () => setSeat(readSeat());
    sync();
    window.addEventListener("qvitrn-seat", sync);
    return () => window.removeEventListener("qvitrn-seat", sync);
  }, []);

  async function go() {
    setBusy(true);
    setResult(null);
    try {
      const digest = await sha384Hex(`${kind}|${seat.id}|${seat.chain}|${label}|${Date.now()}`);
      setResult(await postRail({ action: "anchor", kind, label, digest }));
    } catch {
      setResult({ ok: false, chain: seat.chain, kind, seat: seat.id, digest: "", detail: "The desk could not reach the rail." });
    } finally {
      setBusy(false);
    }
  }

  const network = seat.chain === "midnight" ? "Midnight Preview" : seat.chain === "starknet" ? "Starknet Sepolia" : "Hedera testnet";
  return (
    <section className="rounded-md border border-line-dark p-3" data-testid={`rail-${kind}`}>
      <p className="font-mono text-[11px] tracking-widest text-copper uppercase">Anchor on the selected chain</p>
      <p className="mt-1 text-sm">{seat.chain === "midnight" ? `This button is the desk operator wallet, not the wallet you connect above. It asks Preview for one native transfer. A link appears only after the indexer lists it. The transfer does not store the epoch. Nothing here is mainnet.` : `${seat.name} runs ${label} on ${network}. A link appears only after that network lists the transaction. Nothing here is mainnet.`}</p>
      <button type="button" className="mt-2 min-h-11 rounded-md bg-[#e85d04] px-3 font-mono text-xs text-[#1a0d09] disabled:opacity-50" disabled={busy} onClick={() => void go()}>
        {busy ? "Waiting for the chain" : `Anchor ${label}`}
      </button>
      {result ? (
        <p className="mt-2 text-sm">
          {result.detail}{" "}
          {result.ok && result.url && result.tx ? (
            <a className="break-all underline" href={result.url} target="_blank" rel="noreferrer">{result.tx}</a>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}
