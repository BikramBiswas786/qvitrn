import { useState } from "react";

const RAILS = [
  { id: "midnight", name: "Midnight Preview" },
  { id: "starknet", name: "Starknet Sepolia" },
  { id: "hedera", name: "Hedera testnet" },
] as const;

type Rail = (typeof RAILS)[number]["id"];

export function PqBridgeForm() {
  const [source, setSource] = useState<Rail>("hedera");
  const [dest, setDest] = useState<Rail>("starknet");
  const [amount, setAmount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string>("");

  const witness = RAILS.find((rail) => rail.id !== source && rail.id !== dest)?.name ?? "Pick two different rails";

  async function move(live: boolean) {
    setBusy(true);
    setResult("");
    try {
      const sent = await fetch("/api/rail", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "bridge",
          source,
          dest,
          amount,
          nonce: `n${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
          expiry: Date.now() + 10 * 60 * 1000,
          dryRun: !live,
          confirm: live ? "testnet-move" : undefined,
        }),
      });
      const body = (await sent.json()) as { detail?: string; digest?: string; verified?: boolean; writes?: { chain?: string; ok?: boolean; url?: string; detail?: string }[] };
      const legs = (body.writes ?? []).map((leg) => `${leg.chain}: ${leg.ok ? leg.url || "listed" : leg.detail || "not written"}`).join("\n");
      setResult([body.verified === false ? "Seal refused. Nothing was written." : "", body.detail || "No detail.", body.digest ? `Digest ${body.digest}` : "", legs].filter(Boolean).join("\n"));
    } catch {
      setResult("The desk could not reach the bridge.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 border border-line p-4" data-testid="pq-bridge">
      <h2 className="font-serif text-2xl">Post-quantum bridge</h2>
      <p className="text-sm leading-relaxed">
        One intent names the source, the destination, the third rail, and the amount. The desk seals that intent with ML-DSA-65. A changed byte is refused and writes nothing.
        The three units stay different test units. This is not an atomic settlement and not mainnet. Dry run is the default.
      </p>
      <label className="text-sm">
        Source
        <select className="mt-1 block w-full border border-line bg-paper px-2 py-2" value={source} onChange={(event) => setSource(event.target.value as Rail)}>
          {RAILS.map((rail) => <option key={rail.id} value={rail.id}>{rail.name}</option>)}
        </select>
      </label>
      <label className="text-sm">
        Destination
        <select className="mt-1 block w-full border border-line bg-paper px-2 py-2" value={dest} onChange={(event) => setDest(event.target.value as Rail)}>
          {RAILS.map((rail) => <option key={rail.id} value={rail.id}>{rail.name}</option>)}
        </select>
      </label>
      <label className="text-sm">
        Amount, 1 to 100 raw units
        <input className="mt-1 block w-full border border-line bg-paper px-2 py-2" inputMode="numeric" value={amount} onChange={(event) => setAmount(Number(event.target.value))} />
      </label>
      <p className="font-mono text-xs">Third rail, the witness: {witness}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 border border-ink px-3 font-mono text-xs" disabled={busy} onClick={() => void move(false)}>Dry run</button>
        <button type="button" className="min-h-11 bg-ink px-3 font-mono text-xs text-paper disabled:opacity-40" disabled={busy} onClick={() => void move(true)}>Move on testnet</button>
      </div>
      {result ? <pre className="whitespace-pre-wrap text-sm">{result}</pre> : null}
    </section>
  );
}
