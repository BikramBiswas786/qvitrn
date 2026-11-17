import { useState } from "react";
// Person 1 only. Hedera and Starknet keep their own pages.
import { RailAnchor } from "@/components/qvitrn/rail-anchor";
import { epochPublicCheck, epochSeal } from "@/lib/midnight/epoch.mjs";

const COPY: Record<string, { title: string; body: string }> = {
  seal: {
    title: "Seal the bytes here. Midnight does not use a Hedera topic.",
    body: "Pick files. This browser hashes every byte, then signs that list with ML-DSA-65 and SLH-DSA-SHA2-128s, wraps a fresh key with ML-KEM-768, and binds all of it with a one-time SHA-256 chain. Hedera mirror, QVUSD, and HBAR are not this page.",
  },
  vault: {
    title: "The file hash is sealed in this browser. No 1 HBAR file copy.",
    body: "Midnight Preview has no Hedera file service. The epoch signs the SHA-384 of the file you pick. The secret stays in this tab. Download the public seal. There is no operator account and no classical payee on this seat.",
  },
  stamp: {
    title: "Stamp the text here. The topic is not 0.0.11345042.",
    body: "The text never leaves this browser. The epoch signs its SHA-384. There is no QVUSD price and no Hedera job on Person 1.",
  },
  verify: {
    title: "Check a Midnight epoch file. Not a mirror sequence.",
    body: "Paste the JSON this desk downloaded. The check recomputes ML-DSA-65, SLH-DSA-SHA2-128s, and the hash chain. It does not call a Hedera mirror.",
  },
  demos: {
    title: "One epoch covers the demo set.",
    body: "Person 1 does not walk the Hedera faucet. Cut one epoch over the 24 names, then anchor that digest on Midnight Preview.",
  },
  "action-guard": {
    title: "The policy digest is an epoch, not a Hedera note.",
    body: "Action Guard still decides locally. The seal on this seat is the dual-family epoch. The bar's anchor is a Midnight Preview transfer of that digest.",
  },
  recovery: {
    title: "Recovery material is an epoch. Not a Hedera account key.",
    body: "The lab can still rehearse shares in this browser. This seat seals that rehearsal with a fresh epoch. It does not register a classical Hedera key.",
  },
};

const DEMOS = ["batch", "rollup", "witness", "consume", "fault", "job-batch", "escrow", "threshold-escrow", "threshold-signature", "ladder", "custody", "spend-guard", "key-upgrade", "relay", "royalty", "desk", "attest", "fair-draw", "bridge", "cage", "quote", "stamp", "seal", "vault"];

export function MidnightProduct({ kind }: { kind: string }) {
  const copy = COPY[kind] ?? COPY.seal;
  const [text, setText] = useState(kind === "demos" ? DEMOS.join("\n") : "");
  const [fileName, setFileName] = useState("");
  const [seal, setSeal] = useState<ReturnType<typeof epochSeal>["publicSeal"] | null>(null);
  const [live, setLive] = useState<ReturnType<typeof epochSeal>["live"] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pasted, setPasted] = useState<ReturnType<typeof epochPublicCheck> | null>(null);

  async function cut() {
    setBusy(true);
    setError("");
    setPasted(null);
    const statement = text || `${kind} on Midnight Preview`;
    setTimeout(() => {
      try {
        const next = epochSeal(statement);
        setSeal(next.publicSeal);
        setLive(next.live);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "The epoch did not finish.");
      } finally {
        setBusy(false);
      }
    }, 30);
  }

  async function takeFile(file: File | null) {
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const digest = await crypto.subtle.digest("SHA-384", bytes);
    const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    setFileName(`${file.name} · ${file.size} bytes`);
    setText(hex);
  }

  function download() {
    if (!seal) return;
    const blob = new Blob([JSON.stringify(seal, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `midnight-${kind}-epoch.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function checkPasted(raw: string) {
    try {
      setPasted(epochPublicCheck(JSON.parse(raw)));
      setError("");
    } catch (cause) {
      setPasted(null);
      setError(cause instanceof Error ? cause.message : "That file is not an epoch seal.");
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-8" data-page={`midnight-${kind}`}>
      <RailAnchor kind={kind} label={kind} />
      <p className="font-mono text-xs tracking-widest text-copper uppercase">Midnight Preview · {kind} · not Hedera</p>
      <h1 className="font-serif text-4xl">{copy.title}</h1>
      <p className="text-lg leading-relaxed">{copy.body}</p>
      {kind === "verify" ? (
        <textarea className="min-h-40 border border-line bg-paper p-3 font-mono text-xs" placeholder="Paste midnight epoch JSON" onChange={(event) => checkPasted(event.target.value)} />
      ) : (
        <>
          {kind === "seal" || kind === "vault" ? (
            <input type="file" onChange={(event) => void takeFile(event.target.files?.[0] ?? null)} />
          ) : null}
          <textarea className="min-h-28 border border-line bg-paper p-3 text-sm" value={text} onChange={(event) => setText(event.target.value)} />
          <button type="button" className="w-fit rounded-md bg-seal px-4 py-2 font-mono text-xs uppercase text-seal-ink disabled:opacity-60" disabled={busy} onClick={() => void cut()}>
            {busy ? "Cutting epoch" : "Cut epoch"}
          </button>
        </>
      )}
      {fileName ? <p className="font-mono text-xs">{fileName}</p> : null}
      {error ? <p className="text-sm text-seal">{error}</p> : null}
      {seal ? (
        <section className="border border-line p-3 text-sm">
          <p>ML-DSA-65 {seal.mlDsa65.verified ? "verified" : "rejected"} · {seal.mlDsa65.signatureBytes} bytes</p>
          <p>SLH-DSA-SHA2-128s {seal.slhDsaSha2_128s.verified ? "verified" : "rejected"} · {seal.slhDsaSha2_128s.signatureBytes} bytes</p>
          <p>ML-KEM-768 ciphertext {seal.mlKem768.cipherTextBytes} bytes · secret stays in this tab{live ? "" : ""}</p>
          <p>WOTS {seal.wots.verified ? "verified" : "rejected"} · {seal.wots.hashes} SHA-256 steps</p>
          <p className="mt-2 break-all font-mono text-xs">Statement {seal.statement}</p>
          <button type="button" className="mt-3 rounded-md border border-line px-3 py-2 font-mono text-xs uppercase" onClick={download}>Download public seal</button>
          <p className="mt-2 text-muted">{seal.claims.isNot}</p>
        </section>
      ) : null}
      {pasted ? (
        <section className="border border-line p-3 font-mono text-xs">
          <p>statement {pasted.statementMatches ? "matches" : "does not match"}</p>
          <p>ML-DSA-65 {pasted.mlDsa65 ? "verified" : "rejected"}</p>
          <p>SLH-DSA {pasted.slhDsaSha2_128s ? "verified" : "rejected"}</p>
          <p>WOTS {pasted.wots ? "verified" : `rejected (${pasted.wotsReason})`}</p>
          <p>{pasted.kem}</p>
        </section>
      ) : null}
    </main>
  );
}
