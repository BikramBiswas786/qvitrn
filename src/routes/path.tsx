import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";

export const Route = createFileRoute("/path")({ component: Path });

const STAMP = 10_000n;
const BATCH = 20_000n;
const TARGETS = [1n, 1_000n, 1_000_000n];

function whole(raw: string): bigint | null {
  if (!/^\d+$/.test(raw)) return null;
  try {
    return BigInt(raw);
  } catch {
    return null;
  }
}

function group(value: bigint): string {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function Path() {
  const [priceRaw, setPriceRaw] = useState("10000");
  const price = useMemo(() => whole(priceRaw), [priceRaw]);
  const usable = price !== null && price > 0n;

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">From one dollar to a million</h1>
      <p className="text-base leading-relaxed text-muted">
        This is arithmetic on the prices the desk actually charges. It is not a forecast, a customer list, or a
        claim that anyone has paid. A stamp quotes 10,000 micro-USD (0.01 USD) and a batch seal 20,000 micro-USD; what you are charged is 1 QVUSD of service credit per run. Check is free. Testnet
        QVUSD is not a dollar until a payer agrees to one.
      </p>
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">Price per seal, micro-USD</span>
        <input
          className="ruled bg-paper px-3 py-3 font-mono text-sm text-ink"
          value={priceRaw}
          onChange={(event) => setPriceRaw(event.target.value.trim())}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 border border-ink px-3 text-sm" onClick={() => setPriceRaw("10000")}>
          Stamp $0.01
        </button>
        <button type="button" className="min-h-11 border border-ink px-3 text-sm" onClick={() => setPriceRaw("20000")}>
          Batch $0.02
        </button>
      </div>
      {usable ? (
        <ul className="flex flex-col gap-3">
          {TARGETS.map((dollars) => {
            const micro = dollars * 1_000_000n;
            const seals = (micro + price - 1n) / price;
            return (
              <li key={dollars.toString()} className="ruled bg-paper px-3 py-3">
                <p className="font-serif text-2xl">${group(dollars)}</p>
                <p className="mt-1 font-mono text-sm">{group(seals)} seals at this price</p>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-seal">Use a positive whole number of micro-USD.</p>
      )}
      <p className="text-sm leading-relaxed text-muted">
        At the stamp price, $1 is 100 seals. $1,000 is 100,000. $1,000,000 is 100,000,000. The operator still pays
        the $0.0008 consensus fee, and the desk stops under 5 ℏ or when the hour is busy. Volume past that reserve
        needs the user to pay their own HBAR. No firm is on a contract.
      </p>
      <p className="font-mono text-xs text-muted">
        Stamp default {group(STAMP)} micro-USD. Batch default {group(BATCH)}.
      </p>
    </main>
  );
}
