import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";

export const Route = createFileRoute("/books")({ component: Books });

const SUBMIT_MICRO = 800n;
const TRANSFER_MICRO = 900n;
const DAY_SECONDS = 86_400n;
const PITCH_DOLLARS = 4_320_000n;
const PITCH_MICRO = PITCH_DOLLARS * 1_000_000n;

function parseWhole(raw: string, max: number): { ok: true; value: bigint } | { ok: false; detail: string } {
  if (!/^\d+$/.test(raw)) return { ok: false, detail: "Use a non-negative whole number." };
  const value = BigInt(raw);
  if (value > BigInt(max)) return { ok: false, detail: "That number is past what this book will compute." };
  return { ok: true, value };
}

function group(value: bigint): string {
  const neg = value < 0n;
  const digits = (neg ? -value : value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return neg ? `-${digits}` : digits;
}

function dollars(micro: bigint): string {
  const neg = micro < 0n;
  const abs = neg ? -micro : micro;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, "0");
  return `${neg ? "-" : ""}${group(whole)}.${frac}`;
}

function Books() {
  const [tollRaw, setTollRaw] = useState("1000");
  const [rateRaw, setRateRaw] = useState("1");
  const [firmsRaw, setFirmsRaw] = useState("0");
  const [slaRaw, setSlaRaw] = useState("5000");
  const [transfer, setTransfer] = useState(false);

  const book = useMemo(() => {
    const toll = parseWhole(tollRaw, 1_000_000_000);
    const rate = parseWhole(rateRaw, 1_000_000);
    const firms = parseWhole(firmsRaw, 1_000_000);
    const sla = parseWhole(slaRaw, 1_000_000);
    if (!toll.ok) return { ok: false as const, detail: `Toll: ${toll.detail}` };
    if (!rate.ok) return { ok: false as const, detail: `Rate: ${rate.detail}` };
    if (!firms.ok) return { ok: false as const, detail: `Firms: ${firms.detail}` };
    if (!sla.ok) return { ok: false as const, detail: `SLA: ${sla.detail}` };
    const cost = SUBMIT_MICRO + (transfer ? TRANSFER_MICRO : 0n);
    const margin = toll.value - cost;
    const dayMicro = margin * rate.value * DAY_SECONDS;
    const needed = margin > 0n ? (PITCH_MICRO + margin - 1n) / margin : null;
    const neededPerSec = needed === null ? null : needed / DAY_SECONDS;
    const neededRemainder = needed === null ? null : needed % DAY_SECONDS;
    const slaMonth = firms.value * sla.value;
    return { ok: true as const, cost, margin, dayMicro, needed, neededPerSec, neededRemainder, slaMonth };
  }, [tollRaw, rateRaw, firmsRaw, slaRaw, transfer]);

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">The books</h1>
      <p className="text-base leading-relaxed text-muted">
        A toll is not income. The figure below uses Hedera’s published fee for a consensus message, $0.0008, and the
        $0.001 toll from the essay. Nothing here is a forecast, a quantum processor, or a balance.
      </p>
      <dl className="grid gap-2 sm:grid-cols-2">
        <Fact label="ConsensusSubmitMessage" value="$0.0008" />
        <Fact label="Token transfer, base" value="$0.0009" />
        <Fact label="Submit with a custom topic fee" value="about $0.05" />
        <Fact label="Essay’s daily figure" value="$4,320,000" />
      </dl>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Toll per message, micro-USD" value={tollRaw} onChange={setTollRaw} />
        <Field label="Messages you can actually submit per second" value={rateRaw} onChange={setRateRaw} />
        <Field label="Firms on a contract" value={firmsRaw} onChange={setFirmsRaw} />
        <Field label="Each contract, USD per month" value={slaRaw} onChange={setSlaRaw} />
      </div>
      <button
        type="button"
        className="ruled bg-surface px-3 py-3 text-left font-mono text-xs tracking-widest text-ink uppercase"
        onClick={() => setTransfer((on) => !on)}
      >
        {transfer ? "Token transfer included in the cost" : "Consensus message only"}
      </button>
      {book.ok ? (
        <dl className="grid gap-2 sm:grid-cols-2">
          <Fact label="Network cost" value={`$${dollars(book.cost)}`} />
          <Fact label="Left after the network" value={`$${dollars(book.margin)}`} />
          <Fact label="A day at the rate you typed" value={`$${dollars(book.dayMicro)}`} />
          <Fact
            label="Messages to clear $4,320,000 in a day"
            value={book.needed === null ? "None. The toll is below the network fee." : group(book.needed)}
          />
          <Fact
            label="That load, per second"
            value={
              book.neededPerSec === null
                ? "The message loses money."
                : book.neededRemainder === 0n
                  ? `${group(book.neededPerSec)} exactly`
                  : `${group(book.neededPerSec)} plus ${group(book.neededRemainder ?? 0n)} messages`
            }
          />
          <Fact label="Typed contracts, per month" value={`$${group(book.slaMonth)}`} />
        </dl>
      ) : (
        <p className="text-sm text-seal">{book.detail}</p>
      )}
      <p className="text-sm leading-relaxed text-muted">
        The dollar figures in this paragraph are Hedera's published network fees, not a Q-VITRN invoice. At a $0.001 toll the network keeps $0.0008 and $0.0002 is left. Clearing $4,320,000 in a day on that remainder
        takes 21,600,000,000 messages, 250,000 a second, before any token movement. Add the token transfer and a
        $0.001 toll is a loss on every message. A topic with a custom fee costs about $0.05 to submit, so the essay’s
        tenth of a cent does not fit that topic either. Firms on a contract start at zero. Testnet tokens are not
        dollars.
      </p>
      <p className="text-sm leading-relaxed text-muted">
        The price that clears the fee is a paid seal, not a tenth-of-a-cent toll. A document stamp on this desk charges
        1 QVUSD of test credit. It does not charge $0.01. Checking that seal is free, so a counterparty does not pay to
        trust a text they already hold. The circuits are eight amplitudes, not quantum hardware. A payer, a mainnet
        account, and a fee someone agreed to are what it takes for the book to leave zero. No such fee is being collected.
      </p>
      <p className="font-mono text-xs">
        <a
          className="underline decoration-line underline-offset-4"
          href="https://docs.hedera.com/networks/fees"
        >
          Hedera fee schedule
        </a>
      </p>
    </main>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="ruled bg-paper px-3 py-3">
      <dt className="font-mono text-xs tracking-widest text-faint uppercase">{label}</dt>
      <dd className="mt-1 font-mono text-sm break-all">{value}</dd>
    </div>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (next: string) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-mono text-xs tracking-widest text-faint uppercase">{label}</span>
      <input
        className="ruled bg-paper px-3 py-3 font-mono text-sm text-ink"
        inputMode="numeric"
        value={value}
        onChange={(event) => onChange(event.target.value.trim())}
      />
    </label>
  );
}
