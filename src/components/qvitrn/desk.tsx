import { useCallback, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { anchorTrace, getDesk } from "@/lib/qvitrn/fns";
import {
  HCS_MAX_BYTES,
  INTENT_SCHEMA,
  ML_DSA_65,
  NETWORK_FEE_BPS,
  PAYEES,
  TOKEN_ID,
  TOOLS,
  TOPIC_ID,
  TOPIC_OPEN_TX,
  type ToolDef,
} from "@/lib/qvitrn/constants";
import { canonicalIntentBytes, type Intent } from "@/lib/qvitrn/intent";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "@/lib/qvitrn/mldsa";
import { toHex } from "@/lib/qvitrn/bytes";
import { sha384Hex } from "@/lib/qvitrn/hash";
import { WalletBar } from "./wallet";
import { formatMicroUsd, quoteRoyalty } from "@/lib/qvitrn/royalty";
import { commitmentOf, encodeAnchor, rosterDocument, sigsDocument } from "@/lib/qvitrn/anchor";
import { basisLabel, expectationMicro, gateLabel, runCircuit } from "@/lib/qvitrn/circuit";

type DeskData = Awaited<ReturnType<typeof getDesk>>;
type AnchorData = Awaited<ReturnType<typeof anchorTrace>>;

function hashscanTx(id: string): string {
  const [account, rest] = id.split("@");
  if (!rest) return `https://hashscan.io/testnet/transaction/${id}`;
  const [secs, nanos] = rest.split(".");
  return `https://hashscan.io/testnet/transaction/${account}-${secs}-${nanos}`;
}

function freshNonce(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export function Desk({ initial }: { initial: DeskData }) {
  const anchor = useServerFn(anchorTrace);
  const reload = useServerFn(getDesk);
  const [status, setStatus] = useState(initial);
  const [toolName, setToolName] = useState<ToolDef["name"]>(TOOLS[0].name);
  const tool = TOOLS.find((item) => item.name === toolName) ?? TOOLS[0];
  const [payee, setPayee] = useState<string>(PAYEES[0].id);
  const [units, setUnits] = useState(tool.units);
  const [rate, setRate] = useState(tool.rateMicroUsd);
  const [purpose, setPurpose] = useState(tool.purpose);
  const [nonce, setNonce] = useState("lattice01");
  const [keys, setKeys] = useState<{ publicKey: Uint8Array; secretKey: Uint8Array } | null>(null);
  const [signature, setSignature] = useState<Uint8Array | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<AnchorData | null>(null);
  const [walletTick, setWalletTick] = useState(0);

  const experiment = useMemo(() => runCircuit(tool.circuit), [tool.circuit]);
  const intent: Intent = useMemo(
    () => ({
      schema: INTENT_SCHEMA,
      sector: tool.sector,
      tool: tool.name,
      payeeAccountId: payee,
      computeUnits: units,
      rateMicroUsd: rate,
      purpose: purpose.trim(),
      nonce,
      circuit: tool.circuit,
      outcome: experiment.outcome,
    }),
    [tool, payee, units, rate, purpose, nonce, experiment.outcome],
  );

  const royalty = quoteRoyalty(intent.computeUnits, intent.rateMicroUsd);
  const message = canonicalIntentBytes(intent);
  const verified = keys && signature ? verifyMlDsa65(signature, message, keys.publicKey) : false;
  const anchorPreview =
    verified && keys && signature && royalty.ok
      ? encodeAnchor({
          intentHash: sha384Hex(message),
          sigCommitment: commitmentOf(sigsDocument(keys.publicKey, signature)),
          pkCommitment: commitmentOf(rosterDocument(keys.publicKey)),
          gross: royalty.grossMicroUsd,
          fee: royalty.feeMicroUsd,
          net: royalty.netMicroUsd,
          payee: intent.payeeAccountId,
          tool: intent.tool,
          circuit: intent.circuit,
        })
      : null;

  const takeAccount = useCallback((id: string) => {
    setPayee(id);
    setSignature(null);
  }, []);

  function pickTool(next: ToolDef) {
    setToolName(next.name);
    setUnits(next.units);
    setRate(next.rateMicroUsd);
    setPurpose(next.purpose);
    setSignature(null);
    setReceipt(null);
    setError(null);
  }

  function cutKey() {
    const next = generateMlDsa65();
    setKeys({ publicKey: next.publicKey, secretKey: next.secretKey });
    setSignature(null);
    setReceipt(null);
    setError(null);
  }

  function sign() {
    if (!keys) return;
    setSignature(signMlDsa65(message, keys.secretKey));
    setReceipt(null);
    setError(null);
  }

  async function commit() {
    if (!keys || !signature) return;
    setBusy(true);
    setError(null);
    try {
      const result = await anchor({
        data: {
          intent,
          publicKeyHex: toHex(keys.publicKey),
          signatureHex: toHex(signature),
        },
      });
      setReceipt(result);
      if (result.status === "rejected" || result.status === "submit_failed") {
        setError(result.detail);
      }
      if (result.status === "anchored") setWalletTick((tick) => tick + 1);
      if (result.status === "anchored" || result.status === "prepared") {
        setStatus(await reload());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "The desk could not reach the operator.");
    } finally {
      setBusy(false);
    }
  }

  const sigBytes = signature?.length ?? 0;
  const over = sigBytes > HCS_MAX_BYTES;

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-8 px-4 py-8 sm:px-8">
      <header className="flex flex-col gap-4 border-b border-line pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Hedera testnet</p>
          <h1 className="mt-1 font-serif text-4xl leading-none">Q-VITRN</h1>
          <p className="mt-2 max-w-md text-base text-muted">
            Post-quantum signatures, verified and anchored on a public ledger anyone can re-read. ML-DSA-65 signs; Hedera keeps the record. Not a quantum processor.
          </p>
          <a href="/start" className="mt-3 inline-block font-mono text-sm underline">
            New here? Start free: connect, press Set up (free testnet HBAR, QVUSD and credit), then run any service for 1 QVUSD →
          </a>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-xs text-ink sm:text-right">
          <dt className="text-faint">Operator</dt>
          <dd>{status.operatorId}</dd>
          <dt className="text-faint">Balance</dt>
          <dd>{status.balanceHbar ? `${status.balanceHbar} ℏ` : "—"}</dd>
          <dt className="text-faint">Topic</dt>
          <dd>
            <a
              className="underline decoration-line underline-offset-4"
              href={`https://hashscan.io/testnet/topic/${TOPIC_ID}`}
            >
              {status.topicId}
            </a>
          </dd>
          <dt className="text-faint">Token</dt>
          <dd>
            <a className="underline decoration-line underline-offset-4" href={`https://hashscan.io/testnet/token/${TOKEN_ID}`}>
              {status.tokenId}
            </a>
          </dd>
          <dt className="text-faint">Treasury</dt>
          <dd>{status.treasuryMicroUsd ? `${status.treasuryMicroUsd} µ$` : "0 µ$"}</dd>
          <dt className="text-faint">Key</dt>
          <dd>{status.operatorReady ? "loaded" : "unset"}</dd>
        </dl>
      </header>
      <WalletBar onAccount={takeAccount} refresh={walletTick} />

      <section className="ruled bg-paper p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-serif text-2xl">{experiment.label}</h2>
          <p className="font-mono text-xs tracking-widest text-muted uppercase">
            {experiment.qubits} qubits · {experiment.gates.length} gates
          </p>
        </div>
        <p className="mt-2 max-w-2xl text-sm text-muted">{experiment.claim}</p>
        <p className="mt-3 font-mono text-xs leading-relaxed text-ink">{experiment.gates.map(gateLabel).join("   ")}</p>
        <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-8">
          {experiment.ppm.map((weight, index) => (
            <div key={basisLabel(index, experiment.qubits)} className="flex flex-col justify-end gap-1">
              <div className="flex h-16 items-end bg-line">
                <div
                  className="w-full bg-seal"
                  style={{ height: weight === 0 ? "0%" : `${Math.max(4, Math.round(weight / 10000))}%` }}
                />
              </div>
              <span className="font-mono text-[10px] text-faint">{basisLabel(index, experiment.qubits)}</span>
              <span className="font-mono text-[10px] text-ink">{(weight / 10000).toFixed(1)}%</span>
            </div>
          ))}
        </div>
        {expectationMicro(experiment.id, experiment.ppm) !== null ? (
          <p className="mt-3 font-mono text-xs text-ink">
            Cut expectation {((expectationMicro(experiment.id, experiment.ppm) ?? 0) / 1_000_000).toFixed(4)}
          </p>
        ) : null}
        <p className="mt-3 text-sm text-muted">{experiment.note} Not a quantum processor. Not a blind computation.</p>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <form
          className="ruled flex flex-col gap-5 bg-paper p-5"
          onSubmit={(event) => {
            event.preventDefault();
            void commit();
          }}
        >
          <div>
            <p className="font-mono text-xs tracking-widest text-muted uppercase">Sector</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {TOOLS.map((item) => (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => pickTool(item)}
                  className={
                    "min-h-11 border px-2 py-2 text-left text-sm " +
                    (item.name === tool.name ? "border-ink bg-ink text-paper" : "border-line bg-paper text-ink")
                  }
                >
                  <span className="block font-mono text-xs tracking-widest uppercase opacity-70">{item.sector}</span>
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1 text-sm">
            <span className="font-mono text-xs tracking-widest text-muted uppercase">Payee</span>
            <input
              list="desk-payees"
              className="min-h-11 border border-line bg-paper px-3 font-mono"
              value={payee}
              onChange={(event) => {
                setPayee(event.target.value.trim());
                setSignature(null);
              }}
            />
            <datalist id="desk-payees">
              {PAYEES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </datalist>
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <NumberField label="Compute units" value={units} onChange={setUnits} onDirty={() => setSignature(null)} />
            <NumberField
              label="Rate, micro-USD"
              value={rate}
              onChange={setRate}
              onDirty={() => setSignature(null)}
            />
          </div>

          <label className="flex flex-col gap-1 text-sm">
            <span className="font-mono text-xs tracking-widest text-muted uppercase">Purpose</span>
            <input
              className="min-h-11 border border-line bg-paper px-3"
              value={purpose}
              maxLength={160}
              onChange={(event) => {
                setPurpose(event.target.value);
                setSignature(null);
              }}
            />
          </label>

          <div className="flex items-end gap-2">
            <label className="flex flex-1 flex-col gap-1 text-sm">
              <span className="font-mono text-xs tracking-widest text-muted uppercase">Nonce</span>
              <input
                className="min-h-11 border border-line bg-paper px-3 font-mono"
                value={nonce}
                onChange={(event) => {
                  setNonce(event.target.value);
                  setSignature(null);
                }}
              />
            </label>
            <button
              type="button"
              className="min-h-11 border border-line px-3 font-mono text-xs"
              onClick={() => {
                setNonce(freshNonce());
                setSignature(null);
              }}
            >
              Roll
            </button>
          </div>

          {royalty.ok ? (
            <dl className="grid grid-cols-3 gap-2 border-t border-line pt-4 font-mono text-xs">
              <div>
                <dt className="text-faint">Gross</dt>
                <dd className="mt-1 text-sm text-ink">${formatMicroUsd(royalty.grossMicroUsd)}</dd>
              </div>
              <div>
                <dt className="text-faint">Fee {NETWORK_FEE_BPS} bps</dt>
                <dd className="mt-1 text-sm text-ink">${formatMicroUsd(royalty.feeMicroUsd)}</dd>
              </div>
              <div>
                <dt className="text-faint">Net</dt>
                <dd className="mt-1 text-sm text-ink">${formatMicroUsd(royalty.netMicroUsd)}</dd>
              </div>
            </dl>
          ) : (
            <p className="text-sm text-seal">{royalty.detail}</p>
          )}

          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={cutKey} className="min-h-11 flex-1 border border-ink px-3 text-sm">
              {keys ? "Cut a new key" : "Cut a lattice key"}
            </button>
            <button
              type="button"
              onClick={sign}
              disabled={!keys}
              className="min-h-11 flex-1 border border-ink px-3 text-sm disabled:opacity-40"
            >
              Sign intent
            </button>
            <button
              type="submit"
              disabled={!verified || !anchorPreview?.ok || busy}
              className="min-h-11 flex-1 bg-seal px-3 text-sm text-seal-ink disabled:opacity-40"
            >
              {busy ? "Anchoring…" : "Anchor on testnet"}
            </button>
          </div>
          {error ? <p className="text-sm text-seal">{error}</p> : null}
        </form>

        <aside className="flex flex-col gap-4">
          <article className="ruled bg-surface p-5">
            <p className="font-mono text-xs tracking-widest text-muted uppercase">Size gate</p>
            <p className="mt-3 font-serif text-3xl leading-none">
              {sigBytes || "—"}
              <span className="text-lg text-muted"> / {HCS_MAX_BYTES}</span>
            </p>
            <p className="mt-2 text-sm text-muted">
              ML-DSA-65 signature is {ML_DSA_65.signatureBytes} bytes. Consensus messages stop at {HCS_MAX_BYTES}.{" "}
              {over ? "This signature cannot ride the topic." : "Sign to see the overflow."}
            </p>
            <div className="mt-4 h-2 bg-line">
              <div className="h-2 bg-seal" style={{ width: `${Math.min(100, (sigBytes / HCS_MAX_BYTES) * 100)}%` }} />
            </div>
            <dl className="mt-4 grid gap-2 font-mono text-xs">
              <Row k="Public key" v={keys ? `${keys.publicKey.length} bytes` : "not cut"} />
              <Row k="Fingerprint" v={keys ? sha384Hex(keys.publicKey).slice(0, 16) : "—"} />
              <Row k="Verify" v={signature ? (verified ? "holds" : "broken") : "unsigned"} />
              <Row k="Anchor" v={anchorPreview && anchorPreview.ok ? `${anchorPreview.bytes} bytes` : "not ready"} />
            </dl>
          </article>

          <article className="ruled bg-paper p-5">
            <p className="font-mono text-xs tracking-widest text-muted uppercase">Commitment</p>
            <pre className="mt-3 max-h-48 overflow-auto font-mono text-xs leading-relaxed break-all whitespace-pre-wrap text-ink">
              {anchorPreview && anchorPreview.ok ? anchorPreview.json : "Sign a valid intent. The anchor appears here."}
            </pre>
          </article>

          {receipt ? <ReceiptCard receipt={receipt} /> : null}
        </aside>
      </section>

      <section className="ruled bg-paper p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-serif text-2xl">Topic log</h2>
          <a className="font-mono text-xs underline decoration-line underline-offset-4" href={hashscanTx(TOPIC_OPEN_TX)}>
            Opened {TOPIC_OPEN_TX}
          </a>
        </div>
        <ul className="mt-4 flex flex-col divide-y divide-line">
          {status.messages.length === 0 ? (
            <li className="py-3 text-sm text-muted">Mirror has not returned messages yet.</li>
          ) : (
            status.messages.map((row) => (
              <li key={row.sequence} className="grid gap-1 py-3 sm:grid-cols-[4rem_1fr]">
                <span className="font-mono text-xs text-seal">#{row.sequence}</span>
                <span className="font-mono text-xs leading-relaxed break-all text-ink">{row.message}</span>
              </li>
            ))
          )}
        </ul>
        <p className="mt-4 text-sm text-muted">
          SHA-384 is not information-theoretic security. Fair ordering is not either.{" "}
          <Link to="/offer" className="underline decoration-line underline-offset-4">
            Offer
          </Link>
          .{" "}
          <Link to="/path" className="underline decoration-line underline-offset-4">
            Path
          </Link>
          .{" "}
          <Link to="/consume" className="underline decoration-line underline-offset-4">
            Consume
          </Link>
          .{" "}
          <Link to="/starstream" className="underline decoration-line underline-offset-4">
            Ideas we borrowed
          </Link>
          .{" "}
          <Link to="/batch" className="underline decoration-line underline-offset-4">
            Batch
          </Link>
          .{" "}
          <Link to="/ready" className="underline decoration-line underline-offset-4">
            Readiness
          </Link>
          .{" "}
          <Link to="/field" className="underline decoration-line underline-offset-4">
            The field
          </Link>
          .{" "}
          <Link to="/timeline" className="underline decoration-line underline-offset-4">
            Timeline
          </Link>
          .{" "}
          <Link to="/card" className="underline decoration-line underline-offset-4">
            Key card
          </Link>
          .{" "}
          <Link to="/why" className="underline decoration-line underline-offset-4">
            Why
          </Link>
          .{" "}
          <Link to="/services" className="underline decoration-line underline-offset-4">
            Services
          </Link>
          .{" "}
          <Link to="/stamp" className="underline decoration-line underline-offset-4">
            Stamp
          </Link>
          .{" "}
          <Link to="/check" className="underline decoration-line underline-offset-4">
            Check
          </Link>
          .{" "}
          <Link to="/method" className="underline decoration-line underline-offset-4">
            The method
          </Link>
          .{" "}
          <Link to="/books" className="underline decoration-line underline-offset-4">
            The books
          </Link>
          .{" "}
          <Link to="/build" className="underline decoration-line underline-offset-4">
            For a caller
          </Link>
          .
        </p>
      </section>
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  onDirty,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  onDirty: () => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-mono text-xs tracking-widest text-muted uppercase">{label}</span>
      <input
        inputMode="numeric"
        className="min-h-11 border border-line bg-paper px-3 font-mono"
        value={value}
        onChange={(event) => {
          const next = Number(event.target.value.replace(/[^\d]/g, ""));
          onChange(Number.isFinite(next) ? next : 0);
          onDirty();
        }}
      />
    </label>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-faint">{k}</dt>
      <dd className="text-right">{v}</dd>
    </div>
  );
}

function ReceiptCard({ receipt }: { receipt: AnchorData }) {
  if (receipt.status === "anchored") {
    return (
      <article className="bg-ink p-5 text-paper">
        <p className="font-mono text-xs tracking-widest uppercase">Anchored</p>
        <p className="mt-2 font-serif text-2xl">Sequence {receipt.sequence ?? "—"}</p>
        <a className="mt-3 block font-mono text-xs break-all underline" href={hashscanTx(receipt.transactionId)}>
          {receipt.transactionId}
        </a>
        <p className="mt-2 font-mono text-xs text-line">
          {receipt.bytes} bytes on {receipt.topicId}
        </p>
        {receipt.settlement.status === "settled" ? (
          <div className="mt-4 border-t border-line pt-3 font-mono text-xs">
            <p>
              Paid {receipt.settlement.net} QVUSD to {receipt.settlement.payee}. This is token {receipt.settlement.tokenId}, not HBAR. The ℏ balance does not change.
            </p>
            <p className="mt-1 text-line">Fee {receipt.settlement.fee} stays in the treasury.</p>
            <a className="mt-2 block underline" href={`https://hashscan.io/testnet/account/${receipt.settlement.payee}`}>
              {receipt.settlement.payee} on HashScan
            </a>
            {receipt.settlement.transferTx ? (
              <a className="mt-2 block break-all underline" href={hashscanTx(receipt.settlement.transferTx)}>
                {receipt.settlement.transferTx}
              </a>
            ) : null}
          </div>
        ) : receipt.settlement.status === "not_minted" ? (
          <p className="mt-3 text-sm">
            The connected account {receipt.settlement.payee} is the payee on this sequence. The transaction id starts
            with the operator because that account pays the topic fee. No token was minted. {receipt.settlement.detail}
          </p>
        ) : (
          <p className="mt-3 text-sm text-seal-ink">Anchor stands. Settlement failed: {receipt.settlement.detail}</p>
        )}
      </article>
    );
  }
  if (receipt.status === "prepared") {
    return (
      <article className="ruled bg-paper p-5">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Prepared</p>
        <p className="mt-2 text-sm">Not submitted. Reason: {receipt.reason}. No sequence number.</p>
      </article>
    );
  }
  return null;
}
