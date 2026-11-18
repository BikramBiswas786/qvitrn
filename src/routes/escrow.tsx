import { createFileRoute } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useCallback, useState } from "react";
import { WalletBar } from "@/components/qvitrn/wallet";
import { QuickRun } from "@/components/qvitrn/quick-run";
import { ProductStrip } from "@/components/qvitrn/product-strip";
import { FileVault } from "@/components/qvitrn/file-vault";

export const Route = createFileRoute("/escrow")({ component: function MidnightGated() {
    return <MidnightRoute kind="escrow"><Escrow /></MidnightRoute>;
  } });

const CAGE = "0.0.11357853";
const DEFAULT_SCHEDULE = "0.0.11358624";

type PrepOk = { ok: true; scheduleId: string; payer: string; transactionHex: string; detail: string };
type SubOk = { ok: true; transactionId: string; status: string; scheduleId?: string };
type ApiErr = { ok: false; detail: string };

function hashscanTx(id: string): string {
  const [account, rest] = id.split("@");
  if (!rest) return `https://hashscan.io/testnet/transaction/${id}`;
  const [secs, nanos] = rest.split(".");
  return `https://hashscan.io/testnet/transaction/${account}-${secs}-${nanos}`;
}

function Escrow() {
  const [payer, setPayer] = useState("0.0.11353344");
  const [scheduleId, setScheduleId] = useState(DEFAULT_SCHEDULE);
  const [hex, setHex] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(
    `Cage ${CAGE} holds 1 ℏ behind a 2-of-2 (operator + your public key). Schedule ${DEFAULT_SCHEDULE} already has the operator signature. You only ScheduleSign. Never paste a private key.`,
  );
  const [receipt, setReceipt] = useState<string | null>(null);

  const takeAccount = useCallback((id: string) => setPayer(id), []);

  async function prepare() {
    setBusy(true);
    setReceipt(null);
    try {
      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "scheduleSignPrepare", scheduleId, payer }),
      });
      const body = (await res.json()) as PrepOk | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setHex(body.transactionHex);
      setNote(body.detail);
    } catch {
      setNote("The schedule prepare route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    setBusy(true);
    setReceipt(null);
    try {
      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "scheduleSignSubmit", transactionHex: hex.trim() }),
      });
      const body = (await res.json()) as SubOk | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setReceipt(body.transactionId);
      setNote(`ScheduleSign ${body.status}. When both keys are present the cage release executes.`);
    } catch {
      setNote("The schedule submit route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-16">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Stage 9</p>
        <h1 className="mt-2 font-serif text-4xl">Work escrow release</h1>
        <ProductStrip
          line="Threshold suite · escrow"
          price="Release is one scheduled transaction. The desk fee is test credit. There is no dollar invoice."
          settles="Two classical signatures still collect the Hedera schedule. The lattice check, where this page has one, happens before the desk submits."
          limit="A schedule is not a vault. The work file, if it must stay sealed, goes in the vault. The account key is still ECDSA."
          links={[
            { to: "/vault", label: "Seal the work file" },
            { to: "/tthreshold", label: "Threshold" },
            { to: "/products", label: "Products" },
          ]}
        />
        <QuickRun ids={["escrow"]} />
        <p className="mt-3 text-sm leading-6">
          The desk already signed schedule {DEFAULT_SCHEDULE}. Your wallet adds the second signature. The operator alone
          still cannot withdraw.
        </p>
      </header>
      <WalletBar onAccount={takeAccount} />
      <section className="flex flex-col gap-3 border-t border-line pt-4">
        <label className="font-mono text-xs text-muted">
          Schedule id
          <input
            className="mt-1 min-h-11 w-full border border-line bg-paper px-3 font-mono text-sm"
            value={scheduleId}
            onChange={(e) => setScheduleId(e.target.value.trim())}
          />
        </label>
        <label className="font-mono text-xs text-muted">
          Your account (ScheduleSign payer)
          <input
            className="mt-1 min-h-11 w-full border border-line bg-paper px-3 font-mono text-sm"
            value={payer}
            onChange={(e) => setPayer(e.target.value.trim())}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="min-h-11 border border-ink px-3 text-sm disabled:opacity-40"
            disabled={busy}
            onClick={() => void prepare()}
          >
            {busy ? "Working…" : "Prepare ScheduleSign"}
          </button>
          <button
            type="button"
            className="min-h-11 border border-ink px-3 text-sm disabled:opacity-40"
            disabled={busy || hex.trim().length < 64}
            onClick={() => void submit()}
          >
            Submit signed ScheduleSign
          </button>
        </div>
      </section>
      <label className="font-mono text-xs text-muted">
        ScheduleSign hex
        <textarea
          className="mt-1 min-h-32 w-full border border-line bg-paper px-3 py-2 font-mono text-xs break-all"
          value={hex}
          onChange={(e) => setHex(e.target.value.trim())}
          spellCheck={false}
        />
      </label>
      <p className="text-sm leading-6">{note}</p>
      {receipt ? (
        <p className="font-mono text-xs break-all">
          <a href={hashscanTx(receipt)} target="_blank" rel="noreferrer">
            {receipt}
          </a>
        </p>
      ) : null}
      <section className="border-t border-line pt-4 text-sm leading-6">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Sign the schedule</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>
            Open{" "}
            <a href={`https://hashscan.io/testnet/schedule/${DEFAULT_SCHEDULE}`} target="_blank" rel="noreferrer">
              schedule {DEFAULT_SCHEDULE}
            </a>{" "}
            and confirm one operator signature is already there.
          </li>
          <li>Press Prepare ScheduleSign here, sign the hex with 0.0.11353344, paste signed bytes, Submit.</li>
          <li>Or schedule-sign {DEFAULT_SCHEDULE} with that account's ECDSA key. MetaMask connects the account; it does not sign the schedule.</li>
          <li>When the schedule executes, 1 ℏ leaves cage {CAGE} under both signatures.</li>
        </ol>
      </section>
      <FileVault line="Escrow · the work file" />
    </main>
  );
}
