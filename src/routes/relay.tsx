import { createFileRoute } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useCallback, useState } from "react";
import { WalletBar } from "@/components/qvitrn/wallet";
import { TOKEN_ID } from "@/lib/qvitrn/constants";
import { QuickRun } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/relay")({ component: function MidnightGated() {
    return <MidnightRoute kind="relay"><Relay /></MidnightRoute>;
  } });

const DEFAULT_TO = "0.0.10728892";

type PrepareOk = {
  ok: true;
  transactionHex: string;
  from: string;
  to: string;
  amount: number;
  tokenId: string;
  detail: string;
};
type SubmitOk = { ok: true; transactionId: string; status: string };
type ApiErr = { ok: false; detail: string };

function hashscanTx(id: string): string {
  const [account, rest] = id.split("@");
  if (!rest) return `https://hashscan.io/testnet/transaction/${id}`;
  const [secs, nanos] = rest.split(".");
  return `https://hashscan.io/testnet/transaction/${account}-${secs}-${nanos}`;
}

function Relay() {
  const [from, setFrom] = useState("0.0.11353344");
  const [to, setTo] = useState(DEFAULT_TO);
  const [amount, setAmount] = useState(1);
  const [hex, setHex] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(
    "Prepare freezes a 1 QVUSD transfer whose payer is your account. The operator never signs it. Connect with MetaMask or paste the account id. MetaMask does not sign Hedera transaction bytes. Sign the frozen hex with that account's ECDSA key, paste it, then Submit.",
  );
  const [receipt, setReceipt] = useState<string | null>(null);

  const takeAccount = useCallback((id: string) => {
    setFrom(id);
  }, []);

  async function prepare() {
    setBusy(true);
    setReceipt(null);
    try {
      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "prepare", from, to, amount }),
      });
      const body = (await res.json()) as PrepareOk | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setHex(body.transactionHex);
      setNote(
        `${body.detail} Token ${body.tokenId}. Validity is under three minutes — sign and submit quickly.`,
      );
    } catch {
      setNote("The prepare route did not answer.");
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
        body: JSON.stringify({ op: "submit", transactionHex: hex.trim() }),
      });
      const body = (await res.json()) as SubmitOk | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setReceipt(body.transactionId);
      setNote(`Broadcast ${body.status}. Payer must be your account; the operator is not a signer.`);
    } catch {
      setNote("The submit route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-16">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Stage 7</p>
        <h1 className="mt-2 font-serif text-4xl">Escrow relay</h1>
        <QuickRun ids={["relay"]} />
        <p className="mt-3 text-sm leading-6">
          Prepare returns unsigned frozen bytes. You sign them in a wallet whose key this desk does not hold. Submit only
          broadcasts. Token {TOKEN_ID}.
        </p>
      </header>
      <WalletBar onAccount={takeAccount} />
      <section className="flex flex-col gap-3 border-t border-line pt-4">
        <label className="font-mono text-xs text-muted">
          From
          <input
            className="mt-1 min-h-11 w-full border border-line bg-paper px-3 font-mono text-sm"
            value={from}
            onChange={(e) => setFrom(e.target.value.trim())}
          />
        </label>
        <label className="font-mono text-xs text-muted">
          To
          <input
            className="mt-1 min-h-11 w-full border border-line bg-paper px-3 font-mono text-sm"
            value={to}
            onChange={(e) => setTo(e.target.value.trim())}
          />
        </label>
        <label className="font-mono text-xs text-muted">
          Amount (QVUSD)
          <input
            className="mt-1 min-h-11 w-full border border-line bg-paper px-3 font-mono text-sm"
            type="number"
            min={1}
            max={2}
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value) || 1)}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="min-h-11 border border-ink px-3 text-sm disabled:opacity-40"
            disabled={busy}
            onClick={() => void prepare()}
          >
            {busy ? "Working…" : "Prepare"}
          </button>
          <button
            type="button"
            className="min-h-11 border border-ink px-3 text-sm disabled:opacity-40"
            disabled={busy || hex.trim().length < 64}
            onClick={() => void submit()}
          >
            Submit signed bytes
          </button>
        </div>
      </section>
      <label className="font-mono text-xs text-muted">
        Transaction hex (unsigned after Prepare; paste signed bytes before Submit)
        <textarea
          className="mt-1 min-h-40 w-full border border-line bg-paper px-3 py-2 font-mono text-xs break-all"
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
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Sign the frozen bytes</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Set From to your ECDSA account (default 0.0.11353344) and press Prepare.</li>
          <li>Copy the hex. Sign those frozen transaction bytes with that account's ECDSA key. MetaMask cannot do this step.</li>
          <li>Paste the signed hex back here and press Submit signed bytes.</li>
          <li>Confirm on HashScan that the transaction id starts with your account, not 0.0.10015230.</li>
        </ol>
      </section>
    </main>
  );
}
