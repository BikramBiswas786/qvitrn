import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { anchorJob } from "@/lib/qvitrn/fns";
import { PAYEES, TOKEN_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { JOB_SCHEMA, canonicalJobBytes, type Job } from "@/lib/qvitrn/job";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "@/lib/qvitrn/mldsa";
import { sha384Text } from "@/lib/qvitrn/hash";
import { toHex } from "@/lib/qvitrn/bytes";
import { formatMicroUsd, quoteRoyalty } from "@/lib/qvitrn/royalty";
import { WalletBar } from "@/components/qvitrn/wallet";
import { signPayment } from "@/lib/qvitrn/wallet";
import { transferAuthorizationMessage } from "@/lib/qvitrn/payer";

export const Route = createFileRoute("/stamp")({ component: Stamp });

const STAMP_UNITS = 1;
const STAMP_RATE = 10_000;

function freshNonce(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function hashscanTx(id: string): string {
  const [account, rest] = id.split("@");
  if (!rest) return `https://hashscan.io/testnet/transaction/${id}`;
  const [secs, nanos] = rest.split(".");
  return `https://hashscan.io/testnet/transaction/${account}-${secs}-${nanos}`;
}

function Stamp() {
  const submit = useServerFn(anchorJob);
  const [text, setText] = useState("");
  const [title, setTitle] = useState("Document stamp");
  const [payee, setPayee] = useState<string>(PAYEES[0].id);
  const [nonce, setNonce] = useState("stamp0001");
  const [keys, setKeys] = useState<{ publicKey: Uint8Array; secretKey: Uint8Array } | null>(null);
  const [signature, setSignature] = useState<Uint8Array | null>(null);
  const [payerSignature, setPayerSignature] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Awaited<ReturnType<typeof anchorJob>> | null>(null);

  const digest = text.length > 0 ? sha384Text(text) : "";
  const job: Job | null = useMemo(() => {
    if (!/^[0-9a-f]{96}$/.test(digest)) return null;
    const purpose = title.trim();
    if (purpose.length < 1 || purpose.length > 160) return null;
    return {
      schema: JOB_SCHEMA,
      tool: "document_stamp",
      payeeAccountId: payee,
      computeUnits: STAMP_UNITS,
      rateMicroUsd: STAMP_RATE,
      purpose,
      nonce,
      payloadSha384: digest,
    };
  }, [digest, title, payee, nonce]);

  const message = job ? canonicalJobBytes(job) : null;
  const verified = Boolean(keys && signature && message && verifyMlDsa65(signature, message, keys.publicKey));
  const royalty = quoteRoyalty(STAMP_UNITS, STAMP_RATE);

  const takeAccount = useCallback((id: string) => {
    setPayee(id);
    setSignature(null);
    setPayerSignature(null);
  }, []);

  function cutKey() {
    const next = generateMlDsa65();
    setKeys({ publicKey: next.publicKey, secretKey: next.secretKey });
    setSignature(null);
    setPayerSignature(null);
    setReceipt(null);
    setError(null);
  }

  function sign() {
    if (!keys || !message) return;
    setSignature(signMlDsa65(message, keys.secretKey));
    setReceipt(null);
    setError(null);
  }

  async function commit() {
    if (!keys || !signature || !job) return;
    setBusy(true);
    setError(null);
    try {
      const result = await submit({
        data: {
          job,
          publicKeyHex: toHex(keys.publicKey),
          signatureHex: toHex(signature),
          payerSignatureHex: payerSignature ?? undefined,
        },
      });
      setReceipt(result);
      if (result.status === "rejected" || result.status === "submit_failed") setError(result.detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The stamp could not reach the operator.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">Document stamp</h1>
      <p className="text-base leading-relaxed text-muted">
        The text stays in this browser. The topic receives a SHA-384 of it, inside a job signed with ML-DSA-65. One
        stamp is {royalty.ok ? `$${formatMicroUsd(royalty.grossMicroUsd)}` : "—"} gross, fee{" "}
        {royalty.ok ? `$${formatMicroUsd(royalty.feeMicroUsd)}` : "—"}, net{" "}
        {royalty.ok ? `$${formatMicroUsd(royalty.netMicroUsd)}` : "—"} in testnet QVUSD. That token is not a dollar.
        The operator pays the consensus fee inside a 5 ℏ reserve. A busy hour or a repeated account is refused.
      </p>
      <WalletBar onAccount={takeAccount} />
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">Title on the receipt</span>
        <input
          className="ruled bg-paper px-3 py-3 font-mono text-sm text-ink"
          value={title}
          maxLength={160}
          onChange={(event) => {
            setTitle(event.target.value);
            setSignature(null);
    setPayerSignature(null);
          }}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">Document</span>
        <textarea
          className="ruled min-h-40 bg-paper px-3 py-3 font-mono text-sm text-ink"
          value={text}
          maxLength={8000}
          onChange={(event) => {
            setText(event.target.value);
            setSignature(null);
    setPayerSignature(null);
          }}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">Payee</span>
        <input
          list="stamp-payees"
          className="ruled bg-paper px-3 py-3 font-mono text-sm text-ink"
          value={payee}
          onChange={(event) => {
            setPayee(event.target.value.trim());
            setSignature(null);
    setPayerSignature(null);
          }}
        />
        <datalist id="stamp-payees">
          {PAYEES.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </datalist>
      </label>
      <dl className="grid gap-2 sm:grid-cols-2">
        <div className="ruled bg-paper px-3 py-3">
          <dt className="font-mono text-xs tracking-widest text-faint uppercase">SHA-384 of the text</dt>
          <dd className="mt-1 font-mono text-sm break-all">{digest || "Type the document."}</dd>
        </div>
        <div className="ruled bg-paper px-3 py-3">
          <dt className="font-mono text-xs tracking-widest text-faint uppercase">Topic / token</dt>
          <dd className="mt-1 font-mono text-sm break-all">
            {TOPIC_ID} / {TOKEN_ID}
          </dd>
        </div>
      </dl>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" className="min-h-11 flex-1 border border-ink px-3 text-sm" onClick={cutKey}>
          Cut a key
        </button>
        <button
          type="button"
          className="min-h-11 flex-1 border border-ink px-3 text-sm disabled:opacity-40"
          disabled={!keys || !job}
          onClick={sign}
        >
          Sign the hash
        </button>
        <button
          type="button"
          className="min-h-11 flex-1 border border-ink px-3 text-sm disabled:opacity-40"
          disabled={!royalty.ok || busy}
          onClick={() => {
            if (!royalty.ok) return;
            void signPayment(transferAuthorizationMessage(payee, royalty.grossMicroUsd, nonce))
              .then((signed) => {
                setPayerSignature(signed);
                setError(signed ? null : "The wallet did not return a signature.");
              })
              .catch(() => setError("The wallet did not sign the mint."));
          }}
        >
          {payerSignature ? "Mint signed" : "Sign the mint"}
        </button>
        <button
          type="button"
          className="min-h-11 flex-1 bg-seal px-3 text-sm text-seal-ink disabled:opacity-40"
          disabled={!verified || busy}
          onClick={() => void commit()}
        >
          {busy ? "Stamping…" : "Stamp on testnet"}
        </button>
        <button
          type="button"
          className="min-h-11 border border-line px-3 font-mono text-xs"
          onClick={() => {
            setNonce(freshNonce());
            setSignature(null);
    setPayerSignature(null);
          }}
        >
          New nonce
        </button>
      </div>
      <p className="font-mono text-xs text-muted">
        Nonce {nonce}. Verify {signature ? (verified ? "holds" : "broken") : "unsigned"}. Mint signature{" "}
        {payerSignature ? "present" : "missing"}. A paid stamp is refused until the payee account signs. The document
        is not in the consensus message.
      </p>
      {error ? <p className="text-sm text-seal">{error}</p> : null}
      {receipt && receipt.status === "anchored" ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm">
            Sequence {receipt.sequence ?? "—"}. Payee {payee}. The link below is the operator paying the topic fee, not a
            transfer to another wallet.{" "}
            <a className="underline decoration-line underline-offset-4" href={hashscanTx(receipt.transactionId)}>
              {receipt.transactionId}
            </a>
          </p>
          <button
            type="button"
            className="min-h-11 border border-ink px-3 text-sm"
            onClick={() => {
              const packet = {
                topicId: receipt.topicId,
                sequence: receipt.sequence,
                transactionId: receipt.transactionId,
                payloadSha384: digest,
                payee,
                title,
              };
              const blob = new Blob([JSON.stringify(packet, null, 2)], { type: "application/json" });
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = `qvitrn-receipt-${receipt.sequence ?? "pending"}.json`;
              link.click();
              URL.revokeObjectURL(url);
            }}
          >
            Download the receipt
          </button>
        </div>
      ) : null}
      {receipt && receipt.status === "prepared" ? (
        <p className="text-sm text-muted">Prepared only. The operator key is not set, so nothing was submitted.</p>
      ) : null}
    </main>
  );
}
