import { useState } from "react";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex } from "@noble/hashes/utils.js";

const RAILS = [
  { id: "hedera", name: "Hedera testnet" },
  { id: "starknet", name: "Starknet Sepolia" },
] as const;
// Midnight Preview is a separate seat. It is not offered here; the intent only names it as the witness label.

type Rail = (typeof RAILS)[number]["id"];
type Reply = { ok?: boolean; detail?: string; digest?: string; canonical?: string; verified?: boolean; signedBy?: string };

async function post(body: Record<string, unknown>): Promise<Reply> {
  const sent = await fetch("/api/rail", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "intent", ...body }) });
  return (await sent.json()) as Reply;
}

/** Cross-rail intent seal. The browser signs; the server only rechecks. Nothing is written to any chain. */
export function PqBridgeForm() {
  const [source, setSource] = useState<Rail>("hedera");
  const [dest, setDest] = useState<Rail>("starknet");
  const [amount, setAmount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string>("");

  const witness = source !== dest ? "Midnight Preview (a label in the intent only; never written from here)" : "Pick two different rails";

  async function seal() {
    setBusy(true);
    setResult("");
    try {
      const intent = {
        source,
        dest,
        amount,
        nonce: `n${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
        expiry: Date.now() + 10 * 60 * 1000,
        dryRun: true,
      };
      const first = await post(intent);
      if (!first.canonical) {
        setResult(first.detail || "The intent was refused.");
        return;
      }
      const keys = ml_dsa65.keygen(crypto.getRandomValues(new Uint8Array(32)));
      const signature = ml_dsa65.sign(new TextEncoder().encode(first.canonical), keys.secretKey);
      const checked = await post({ ...intent, signature: bytesToHex(signature), publicKey: bytesToHex(keys.publicKey) });
      setResult([checked.verified ? "Signed in this browser and rechecked by the server." : "Seal refused.", checked.detail || "", checked.digest ? `Digest ${checked.digest}` : ""].filter(Boolean).join("\n"));
    } catch {
      setResult("The intent check could not be reached. Nothing was written.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 border border-line p-4" data-testid="pq-bridge">
      <h2 className="font-serif text-2xl">Cross-rail intent seal</h2>
      <p className="text-sm leading-relaxed">
        One intent names the source, the destination, the third rail, and the amount. Your browser makes a fresh ML-DSA-65 key and signs the intent; the server only rechecks the signature.
        Nothing moves and no rail is written. The three test units stay different units. Not mainnet.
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
      <button type="button" className="min-h-11 w-fit border border-ink px-3 font-mono text-xs" disabled={busy} onClick={() => void seal()} data-testid="intent-seal">
        {busy ? "Signing" : "Sign and check the intent"}
      </button>
      {result ? <pre className="whitespace-pre-wrap text-sm" data-testid="intent-result">{result}</pre> : null}
    </section>
  );
}
