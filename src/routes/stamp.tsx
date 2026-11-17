import { RailAnchor } from "@/components/qvitrn/rail-anchor";
import { MidnightProduct } from "@/components/qvitrn/midnight-product";
import { useSeat } from "@/components/qvitrn/seat-bar";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { anchorJob } from "@/lib/qvitrn/fns";
import { PAYEES, TOKEN_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { JOB_SCHEMA, canonicalJobBytes, type Job } from "@/lib/qvitrn/job";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "@/lib/qvitrn/mldsa";
import { AUDIT_STAMP_MODES, AUDIT_STAMP_HONESTY, type AuditStampMode } from "@/lib/qvitrn/audit-stamp";
import {
  STAMP_SIGN_MODES,
  HYBRID_SIGN_HONESTY,
  generateHybridKeys,
  signHybrid,
  verifyHybrid,
  type StampSignMode,
  type HybridKeys,
} from "@/lib/qvitrn/hybrid-sign";
import { FALCON_HONESTY, type FalconStampMode } from "@/lib/qvitrn/falcon-meta";
import { FALCON_HYBRID_HONESTY, isFalconHybridMode } from "@/lib/qvitrn/falcon-hybrid";
import { sha384Text } from "@/lib/qvitrn/hash";
import { toHex } from "@/lib/qvitrn/bytes";
import { formatMicroUsd, quoteRoyalty } from "@/lib/qvitrn/royalty";
import { WalletBar } from "@/components/qvitrn/wallet";
import { signPayment } from "@/lib/qvitrn/wallet";
import { transferAuthorizationMessage } from "@/lib/qvitrn/payer";
import { QuickRun } from "@/components/qvitrn/quick-run";
import { ProductStrip } from "@/components/qvitrn/product-strip";
import { QuantumBatch } from "@/components/batch/quantum";
import { FileVault } from "@/components/qvitrn/file-vault";
import { ModelPanel } from "@/components/models/model-panel";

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
  const seat = useSeat();
  const submit = useServerFn(anchorJob);
  const [text, setText] = useState("");
  const [title, setTitle] = useState("Document stamp");
  const [payee, setPayee] = useState<string>(PAYEES[0].id);
  const [nonce, setNonce] = useState("stamp0001");
  const [signMode, setSignMode] = useState<StampSignMode>("mldsa65");
  const [auditMode, setAuditMode] = useState<AuditStampMode>("document");
  const [keys, setKeys] = useState<{ publicKey: Uint8Array; secretKey: Uint8Array } | null>(null);
  const [hybridKeys, setHybridKeys] = useState<HybridKeys | null>(null);
  const [signature, setSignature] = useState<Uint8Array | null>(null);
  const [slhSignature, setSlhSignature] = useState<Uint8Array | null>(null);
  const [hybridReceipt, setHybridReceipt] = useState<string | null>(null);
  const [falconReceipt, setFalconReceipt] = useState<string | null>(null);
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
  const isFalcon = signMode === "falcon-512" || signMode === "falcon-1024";
  const isFalconHybrid = isFalconHybridMode(signMode);
  const verified = Boolean(
    signMode === "mldsa65"
      ? keys && signature && message && verifyMlDsa65(signature, message, keys.publicKey)
      : signMode === "hybrid-mldsa65-slh128f"
        ? hybridKeys &&
          signature &&
          slhSignature &&
          message &&
          verifyHybrid({
            message,
            mldsaPk: hybridKeys.mldsa.publicKey,
            slhPk: hybridKeys.slh.publicKey,
            mldsaSig: signature,
            slhSig: slhSignature,
          })
        : (isFalcon || isFalconHybrid) && Boolean(keys && signature && message),
  );
  const royalty = quoteRoyalty(STAMP_UNITS, STAMP_RATE);

  const takeAccount = useCallback((id: string) => {
    setPayee(id);
    setSignature(null);
    setPayerSignature(null);
  }, []);

  function cutKey() {
    setSignature(null);
    setSlhSignature(null);
    setPayerSignature(null);
    setReceipt(null);
    setHybridReceipt(null);
    setFalconReceipt(null);
    setError(null);
    if (signMode === "falcon-512" || signMode === "falcon-1024" || isFalconHybridMode(signMode)) {
      // Falcon / Falcon-hybrid modes use desk-held ephemeral keys via API (WASM on server).
      setHybridKeys(null);
      setKeys({ publicKey: new Uint8Array(0), secretKey: new Uint8Array(0) });
      return;
    }
    if (signMode === "hybrid-mldsa65-slh128f") {
      const next = generateHybridKeys();
      setHybridKeys(next);
      setKeys({ publicKey: next.mldsa.publicKey, secretKey: next.mldsa.secretKey });
    } else {
      const next = generateMlDsa65();
      setHybridKeys(null);
      setKeys({ publicKey: next.publicKey, secretKey: next.secretKey });
    }
  }

  function sign() {
    if (!message) return;
    setReceipt(null);
    setHybridReceipt(null);
    setFalconReceipt(null);
    setError(null);
    if (signMode === "falcon-512" || signMode === "falcon-1024" || isFalconHybridMode(signMode)) {
      setSignature(new Uint8Array([1])); // placeholder — real sig from desk API on stamp
      setSlhSignature(null);
      return;
    }
    if (signMode === "hybrid-mldsa65-slh128f") {
      if (!hybridKeys) return;
      const hs = signHybrid(message, hybridKeys);
      setSignature(hs.mldsaSig);
      setSlhSignature(hs.slhSig);
    } else {
      if (!keys) return;
      setSignature(signMlDsa65(message, keys.secretKey));
      setSlhSignature(null);
    }
  }

  async function commit() {
    if (!job) return;
    if (isFalconHybridMode(signMode)) {
      if (!message) return;
      setBusy(true);
      setError(null);
      try {
        const href = await fetch("/api/falcon-hybrid-stamp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            mode: signMode,
            purpose: job.purpose,
            messageHex: toHex(message),
          }),
        });
        const fb = await href.json();
        setFalconReceipt(JSON.stringify(fb, null, 2));
        if (!fb.ok) setError(String(fb.detail ?? "Falcon hybrid desk stamp failed."));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Falcon hybrid stamp could not reach the operator.");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (signMode === "falcon-512" || signMode === "falcon-1024") {
      if (!message) return;
      setBusy(true);
      setError(null);
      try {
        const href = await fetch("/api/falcon-stamp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "desk-stamp",
            mode: signMode as FalconStampMode,
            purpose: job.purpose,
            messageHex: toHex(message),
          }),
        });
        const fb = await href.json();
        setFalconReceipt(JSON.stringify(fb, null, 2));
        if (!fb.ok) setError(String(fb.detail ?? "Falcon desk stamp failed."));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Falcon desk stamp could not reach the operator.");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!keys || !signature) return;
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
      if (
        signMode === "hybrid-mldsa65-slh128f" &&
        hybridKeys &&
        signature &&
        slhSignature &&
        message &&
        result.status !== "rejected" &&
        result.status !== "submit_failed"
      ) {
        const href = await fetch("/api/hybrid-stamp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            mode: "hybrid-mldsa65-slh128f",
            purpose: job.purpose,
            messageHex: toHex(message),
            mldsaPkHex: toHex(hybridKeys.mldsa.publicKey),
            mldsaSigHex: toHex(signature),
            slhPkHex: toHex(hybridKeys.slh.publicKey),
            slhSigHex: toHex(slhSignature),
          }),
        });
        const hb = await href.json();
        setHybridReceipt(JSON.stringify(hb, null, 2));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "The stamp could not reach the operator.");
    } finally {
      setBusy(false);
    }
  }

  return seat.chain === "midnight" ? <MidnightProduct kind="stamp" /> : (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <RailAnchor kind="stamp" label="stamp" />
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">Document stamp</h1>
      <ModelPanel where="stamp" />
      <ProductStrip
        line="Integrity receipt · stamp"
        price={royalty.ok ? `$${formatMicroUsd(royalty.grossMicroUsd)} test QVUSD per stamp. Check is free.` : "Price unavailable."}
        settles="The text stays in this browser. The topic stores SHA-384 of it, inside a job signed with ML-DSA-65. You keep the signature. QVUSD here is test credit, not a dollar invoice. A mainnet stamp would be HBAR from your account at about this same published price. That topic is not deployed."
        limit="This is not the file. A stamp does not encrypt anything. To put the file itself in a sealed package, use the vault. The account that pays is still classical."
        links={[
          { to: "/vault", label: "Seal the file" },
          { to: "/check", label: "Check a stamp" },
          { to: "/products", label: "Products" },
        ]}
      />
      <QuantumBatch />
      <QuickRun ids={["stamp"]} />
      <p className="text-base leading-relaxed text-muted">
        The text stays in this browser. The topic receives a SHA-384 of it, inside a job signed with ML-DSA-65. One
        stamp is {royalty.ok ? `$${formatMicroUsd(royalty.grossMicroUsd)}` : "—"} gross, fee{" "}
        {royalty.ok ? `$${formatMicroUsd(royalty.feeMicroUsd)}` : "—"}, net{" "}
        {royalty.ok ? `$${formatMicroUsd(royalty.netMicroUsd)}` : "—"} in testnet QVUSD. That token is not a dollar.
        The operator pays the consensus fee inside a 5 ℏ reserve. A busy hour or a repeated account is refused.
      </p>
      <label className="block font-mono text-xs">
        Sign mode (additive — default mldsa65)
        <select
          className="mt-1 w-full border border-line bg-paper px-3 py-2"
          value={signMode}
          onChange={(e) => {
            setSignMode(e.target.value as StampSignMode);
            setKeys(null);
            setHybridKeys(null);
            setSignature(null);
            setSlhSignature(null);
            setHybridReceipt(null);
            setFalconReceipt(null);
          }}
        >
          {STAMP_SIGN_MODES.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-4 block font-mono text-xs">
        Record schema (additive)
        <select className="mt-1 w-full border border-line bg-paper px-3 py-2" value={auditMode} onChange={(e) => setAuditMode(e.target.value as AuditStampMode)}>
          {AUDIT_STAMP_MODES.map((m) => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
        </select>
      </label>
      {auditMode !== "document" ? <p className="font-mono text-[11px] text-muted">{AUDIT_STAMP_HONESTY}</p> : null}
      {signMode === "hybrid-mldsa65-slh128f" ? (
        <p className="font-mono text-[11px] text-muted">{HYBRID_SIGN_HONESTY}</p>
      ) : null}
      {isFalconHybrid ? (
        <p className="font-mono text-[11px] text-muted">
          {FALCON_HYBRID_HONESTY} Desk path: /api/falcon-hybrid-stamp. mldsa65 remains the default.
        </p>
      ) : null}
      {isFalcon ? (
        <p className="font-mono text-[11px] text-muted">
          {FALCON_HONESTY} Desk-held ephemeral key via /api/falcon-stamp (WASM on server). Cut key → Sign → Stamp runs
          the desk path. mldsa65 remains the default.
        </p>
      ) : null}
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
      {falconReceipt ? (
        <pre className="ruled overflow-auto bg-paper p-3 font-mono text-[11px] text-ink">{falconReceipt}</pre>
      ) : null}
      {hybridReceipt ? (
        <pre className="ruled overflow-auto bg-paper p-3 font-mono text-[11px] text-ink">{hybridReceipt}</pre>
      ) : null}
      <FileVault line="Integrity receipt · the file itself" />
    </main>
  );
}
