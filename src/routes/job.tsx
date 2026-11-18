import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useCallback, useState, useEffect } from "react";
import { WalletBar } from "@/components/qvitrn/wallet";
import { OPERATOR_ID, TOKEN_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { JOB_RECEIPT_PRICE_QVUSD, JOB_RECEIPT_PURPOSE } from "@/lib/qvitrn/job-payload";
import { KEM_PAYLOAD_HONESTY, JOB_PAYLOAD_MODES, type JobPayloadMode } from "@/lib/qvitrn/kem-payload";
import { QuickRun, useConnectedAccount } from "@/components/qvitrn/quick-run";
import { ProductStrip } from "@/components/qvitrn/product-strip";
import { FileVault } from "@/components/qvitrn/file-vault";

export const Route = createFileRoute("/job")({ component: function MidnightGated() {
    return <MidnightRoute kind="job"><JobPage /></MidnightRoute>;
  } });

type PrepareOk = {
  ok: true;
  transactionHex: string;
  from: string;
  to: string;
  amount: number;
  tokenId: string;
  memo: string;
  jobHash: string;
  detail: string;
};
type SubmitOk = { ok: true; transactionId: string; status: string; memo: string | null };
type ApiErr = { ok: false; detail: string };

function hashscanTx(id: string): string {
  const [account, rest] = id.split("@");
  if (!rest) return `https://hashscan.io/testnet/transaction/${id}`;
  const [secs, nanos] = rest.split(".");
  return `https://hashscan.io/testnet/transaction/${account}-${secs}-${nanos}`;
}

function JobPage() {
  const [from, setFrom] = useState("0.0.11353344");
  const [sequence, setSequence] = useState("");
  const [jobHash, setJobHash] = useState("");
  async function recordDemo() {
    const payer = /^0\.0\.[1-9][0-9]*$/.test(from) ? from : undefined;
    const res = await fetch("/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "record_job", arguments: { prompt: "Demo job from /job", model: "example-model", output: "demo output", ...(payer ? { payerAccountId: payer } : {}) } } }),
    });
    const body = (await res.json()) as { result?: { isError?: boolean; content?: { text?: string }[] } };
    const text = body.result?.content?.[0]?.text ?? "";
    try {
      const r = JSON.parse(text) as { sequence?: string; jobHash?: string };
      if (r.sequence) setSequence(String(r.sequence));
      if (r.jobHash) setJobHash(String(r.jobHash));
    } catch {
      setSequence("");
      alert(text || "record_job did not answer");
    }
  }
  const [hex, setHex] = useState("");
  const [payloadMode, setPayloadMode] = useState<JobPayloadMode>("plaintext-hash");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(
    `${JOB_RECEIPT_PURPOSE}: price ${JOB_RECEIPT_PRICE_QVUSD} QVUSD to treasury ${OPERATOR_ID}. Record a job with MCP record_job first (or paste its sequence / job hash). Prepare returns unsigned frozen bytes. Sign the frozen hex with that account's ECDSA key (MetaMask connects the account; it does not sign these bytes), paste it, then Submit. The operator never signs. Paid only when the mirror shows that transfer from a non-desk key.`,
  );
  const [receipt, setReceipt] = useState<string | null>(null);
  const connected = useConnectedAccount();
  useEffect(() => {
    // Autofill from the connected wallet (Quick run above or /start).
    if (connected) {
      setFrom(connected);
    }
  }, [connected]);

  const takeAccount = useCallback((id: string) => {
    setFrom(id);
  }, []);

  async function prepare() {
    setBusy(true);
    setReceipt(null);
    try {
      const res = await fetch("/api/job", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "prepare",
          from,
          sequence: sequence.trim() || undefined,
          jobHash: jobHash.trim() || undefined,
        }),
      });
      const body = (await res.json()) as PrepareOk | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setHex(body.transactionHex);
      setJobHash(body.jobHash);
      setNote(
        `${body.detail} Token ${body.tokenId}. Memo ${body.memo.slice(0, 16)}…. Validity is under three minutes — sign and submit quickly.`,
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
      const res = await fetch("/api/job", {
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
      setNote(`Broadcast ${body.status}. Paid only after the mirror shows this transfer from your account.`);
    } catch {
      setNote("The submit route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  async function refreshStatus() {
    if (!/^[1-9][0-9]{0,9}$/.test(sequence.trim())) {
      setNote("Enter a topic sequence to refresh paid status.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/job", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "status", sequence: sequence.trim() }),
      });
      const body = (await res.json()) as
        | { ok: true; paid: boolean; jobHash: string; verifyCommand: string; detail: string }
        | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setJobHash(body.jobHash);
      setNote(
        body.paid
          ? `Paid. ${body.verifyCommand}`
          : `Unpaid. ${body.detail} Check with: ${body.verifyCommand}`,
      );
    } catch {
      setNote("The status route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-16">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Paid job</p>
        <h1 className="mt-2 font-serif text-4xl">{JOB_RECEIPT_PURPOSE}</h1>
        <ProductStrip
          line="Job receipt"
          price={`${JOB_RECEIPT_PRICE_QVUSD} QVUSD of test credit per receipt. Volume is a batch on the job-batch page, one Merkle root, one signature.`}
          settles="The receipt binds the prompt, the model name, and the output hash. It does not prove the model ran. You keep the text. The topic stores the hash and the lattice signature's fingerprint."
          limit="A receipt is not the output file. Seal the output in the vault if the bytes themselves must stay private. The paying account is still classical."
          links={[
            { to: "/vault", label: "Seal the output" },
            { to: "/jobbatch", label: "Batch" },
            { to: "/products", label: "Products" },
          ]}
        />
        <QuickRun ids={["job"]} />
      <label className="mt-4 block font-mono text-xs">
        Payload mode (additive — default plaintext-hash)
        <select className="mt-1 w-full border border-line bg-paper px-3 py-2" value={payloadMode} onChange={(e) => setPayloadMode(e.target.value as JobPayloadMode)}>
          {JOB_PAYLOAD_MODES.map((m) => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
        </select>
      </label>
      {payloadMode === "mlkem768-wrapped" ? (
        <p className="font-mono text-[11px] text-muted">{KEM_PAYLOAD_HONESTY} Use POST /api/kem-payload (keygen|wrap|anchor). Desk demo: scripts/kem-payload-demo.mjs.</p>
      ) : null}
      {payloadMode === "hqc-wrapped" ? (
        <p className="font-mono text-[11px] text-muted">HQC WASM KEM + AES-GCM (experimental, not FIPS). Use POST /api/kem-payload op hqc-keygen|hqc-wrap|hqc-anchor. Desk demo: scripts/hqc-payload-demo.mjs.</p>
      ) : null}
        <p className="mt-3 text-sm leading-6">
          Record via MCP <span className="font-mono">record_job</span> on{" "}
          <span className="font-mono">/api/mcp</span>, then pay {JOB_RECEIPT_PRICE_QVUSD} QVUSD here. Topic{" "}
          {TOPIC_ID}. Token {TOKEN_ID}. The stamp path does not mint.
        </p>
      </header>
      <WalletBar onAccount={takeAccount} />
      <p className="text-sm leading-6 text-muted">{note}</p>
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">Payer (From)</span>
        <input
          className="ruled bg-paper px-3 py-3 font-mono text-sm"
          value={from}
          onChange={(e) => setFrom(e.target.value.trim())}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">Topic sequence</span>
        <input
          className="ruled bg-paper px-3 py-3 font-mono text-sm"
          value={sequence}
          onChange={(e) => setSequence(e.target.value.trim())}
          placeholder="from record_job"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">Job hash (intent)</span>
        <input
          className="ruled bg-paper px-3 py-3 font-mono text-xs"
          value={jobHash}
          onChange={(e) => setJobHash(e.target.value.trim().toLowerCase())}
          placeholder="optional if sequence is set"
        />
      </label>
      <button
        type="button"
        className="self-start border border-ink px-3 py-1 font-mono text-xs disabled:opacity-50"
        disabled={busy}
        onClick={() => void recordDemo()}
      >
        Record a demo job (fills sequence and hash)
      </button>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className="min-h-11 border border-ink bg-ink px-4 font-mono text-xs text-paper disabled:opacity-50"
          disabled={busy}
          onClick={() => void prepare()}
        >
          Prepare
        </button>
        <button
          type="button"
          className="min-h-11 border border-ink bg-paper px-4 font-mono text-xs disabled:opacity-50"
          disabled={busy || !hex}
          onClick={() => void submit()}
        >
          Submit signed bytes
        </button>
        <button
          type="button"
          className="min-h-11 border border-ink bg-paper px-4 font-mono text-xs disabled:opacity-50"
          disabled={busy}
          onClick={() => void refreshStatus()}
        >
          Refresh paid status
        </button>
      </div>
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">Transaction hex</span>
        <textarea
          className="ruled min-h-40 bg-paper px-3 py-3 font-mono text-xs"
          value={hex}
          onChange={(e) => setHex(e.target.value)}
          spellCheck={false}
        />
      </label>
      {receipt ? (
        <p className="font-mono text-xs">
          <a className="underline" href={hashscanTx(receipt)} target="_blank" rel="noreferrer">
            {receipt}
          </a>
        </p>
      ) : null}
      <p className="text-sm text-muted">
        <Link to="/relay" className="underline">
          Relay
        </Link>{" "}
        is the Stage 7 transfer path. This page is the named job payment. Docs:{" "}
        <span className="font-mono">docs/qvitrn/MCP.md</span>.
      </p>
      <FileVault line="Job receipt · the output file" />
    </main>
  );
}