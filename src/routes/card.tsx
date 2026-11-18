import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useState } from "react";
import { ML_DSA_65 } from "@/lib/qvitrn/constants";
import { generateMlDsa65 } from "@/lib/qvitrn/mldsa";
import { sha384Hex } from "@/lib/qvitrn/hash";
import { toHex } from "@/lib/qvitrn/bytes";

export const Route = createFileRoute("/card")({ component: function MidnightGated() {
    return <MidnightRoute kind="card"><Card /></MidnightRoute>;
  } });

function Card() {
  const [keys, setKeys] = useState<{ publicKey: Uint8Array; secretKey: Uint8Array } | null>(null);

  function cut() {
    const next = generateMlDsa65();
    setKeys({ publicKey: next.publicKey, secretKey: next.secretKey });
  }

  function download() {
    if (!keys) return;
    const body = JSON.stringify(
      {
        alg: "ML-DSA-65",
        publicKeyHex: toHex(keys.publicKey),
        fingerprint: sha384Hex(keys.publicKey),
      },
      null,
      2,
    );
    const blob = new Blob([body], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "qvitrn-public-key.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">Key card</h1>
      <p className="text-base leading-relaxed text-muted">
        Hedera has no ML-DSA account key yet. This card cuts one in the browser so you can rehearse the 2027 key
        before the chain accepts it. The secret stays on this page. Only the public key can be downloaded.
      </p>
      <button type="button" className="min-h-11 bg-seal px-3 text-sm text-seal-ink" onClick={cut}>
        {keys ? "Cut a new key" : "Cut an ML-DSA-65 key"}
      </button>
      {keys ? (
        <dl className="grid gap-2">
          <div className="ruled bg-paper px-3 py-3">
            <dt className="font-mono text-xs tracking-widest text-faint uppercase">Fingerprint, SHA-384</dt>
            <dd className="mt-1 font-mono text-sm break-all">{sha384Hex(keys.publicKey)}</dd>
          </div>
          <div className="ruled bg-paper px-3 py-3">
            <dt className="font-mono text-xs tracking-widest text-faint uppercase">Sizes</dt>
            <dd className="mt-1 font-mono text-sm">
              Public {ML_DSA_65.publicKeyBytes} · secret {ML_DSA_65.secretKeyBytes} · signature{" "}
              {ML_DSA_65.signatureBytes}
            </dd>
          </div>
          <button type="button" className="min-h-11 border border-ink px-3 text-sm" onClick={download}>
            Download the public key
          </button>
        </dl>
      ) : null}
    </main>
  );
}
