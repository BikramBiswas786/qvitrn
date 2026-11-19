import { useEffect, useState } from "react";
import { postRail, readSeat, sha384Hex, type RailResult, type Seat, SEATS } from "@/lib/rail/client";
import { ensureMidnightWatch, midnightAnchorGate, midnightWalletConnected, submitAnchorFromWallet } from "@/components/qvitrn/midnight-wallet";

export function RailAnchor({ kind, label, statement }: { kind: string; label: string; statement?: string }) {
  const [seat, setSeat] = useState<Seat>(SEATS[0]);
  const [busy, setBusy] = useState(false);
  const [walletOn, setWalletOn] = useState(false);
  const [anchorReady, setAnchorReady] = useState(false);
  const [anchorLine, setAnchorLine] = useState("");
  const [result, setResult] = useState<RailResult | null>(null);

  useEffect(() => {
    const sync = () => setSeat(readSeat());
    sync();
    window.addEventListener("qvitrn-seat", sync);
    const syncWallet = () => {
      setWalletOn(midnightWalletConnected());
      const next = midnightAnchorGate();
      setAnchorReady(next.ready);
      setAnchorLine(next.line);
    };
    ensureMidnightWatch();
    syncWallet();
    window.addEventListener("qvitrn-midnight-wallet", syncWallet);
    return () => {
      window.removeEventListener("qvitrn-seat", sync);
      window.removeEventListener("qvitrn-midnight-wallet", syncWallet);
    };
  }, []);

  async function go() {
    setBusy(true);
    setResult(null);
    try {
      const bound = (statement || "").trim().toLowerCase();
      if (seat.chain === "midnight") {
        if (!/^[0-9a-f]{64}$/.test(bound)) {
          setResult({ ok: false, chain: "midnight", kind, seat: seat.id, digest: "", detail: "Cut the epoch first. The anchor binds that 32-byte statement. Nothing was submitted." });
          return;
        }
        const walletResult = await submitAnchorFromWallet(bound);
        setResult({
          ok: walletResult.ok,
          chain: "midnight",
          kind,
          seat: seat.id,
          digest: bound,
          detail: walletResult.detail,
          tx: walletResult.tx,
          url: walletResult.url,
        });
      } else {
        const digest = await sha384Hex(`${kind}|${seat.id}|${seat.chain}|${label}|${Date.now()}`);
        setResult(await postRail({ action: "anchor", kind, label, digest }));
      }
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
      <p className="mt-1 text-sm">
        {seat.chain === "midnight"
          ? "This button uses the wallet you connected above. It authorizes one 1-STAR unshielded tNIGHT self-transfer. The bound value is the epoch statement from the cut above: that is the 32 bytes commit(digest) would store. The legacy cell is not updated. The statement is not inside the extrinsic. Nothing here is mainnet."
          : `${seat.name} runs ${label} on ${network}. The desk account submits this, not a wallet in this browser. The amount is 1 raw unit unless the request names another whole number from 1 to 100. A link appears only after that network lists the transaction. Nothing here is mainnet.`}
      </p>
      <button type="button" className="mt-2 min-h-11 rounded-md bg-[#e85d04] px-3 font-mono text-xs text-[#1a0d09] disabled:opacity-50" disabled={busy || (seat.chain === "midnight" && (!anchorReady || !/^[0-9a-f]{64}$/i.test(statement || "")))} onClick={() => void go()}>
        {busy ? "Waiting for the wallet" : seat.chain === "midnight" && !/^[0-9a-f]{64}$/i.test(statement || "") ? "Cut an epoch first" : seat.chain === "midnight" && !anchorReady ? "Waiting for DUST and the indexer" : `Anchor ${label}`}
      </button>
      {seat.chain === "midnight" ? <p className="mt-2 text-sm" data-testid="midnight-anchor-gate">{anchorLine || (walletOn ? "Checking DUST and the indexer." : "Connect a Preview wallet before anchoring.")}</p> : null}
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
