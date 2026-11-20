import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { INVENTORY } from "@/lib/receipt-protocol/inventory.mjs";
import { LIBRARY, PROFILES } from "@/lib/receipt-protocol/profiles.mjs";
import { createReceipt, fileDigest, verifyReceipt } from "@/lib/receipt-protocol/receipt.mjs";

export const Route = createFileRoute("/receipt")({
  head: () => ({
    meta: [
      { title: "Portable receipt · Q-VITRN" },
      { name: "description", content: "Check an ML-DSA and SLH-DSA receipt in this browser. No wallet. A pass is not an audit and not a chain proof." },
    ],
  }),
  component: ReceiptPage,
});

const PROFILES_LIST = Object.keys(PROFILES);

function ReceiptPage() {
  const [profile, setProfile] = useState("qvitrn-midnight-epoch@1");
  const [kind, setKind] = useState("statement");
  const [message, setMessage] = useState("I approved this text.");
  const [modelId, setModelId] = useState("local-demo");
  const [file, setFile] = useState<File | null>(null);
  const [receiptText, setReceiptText] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");

  const verdict = useMemo(() => (receiptText.trim() ? verifyReceipt(receiptText.trim()) : null), [receiptText]);

  async function cut() {
    setBusy("cut");
    setNote("");
    try {
      let subject: Record<string, unknown> = { text: message };
      if (kind === "file") {
        if (!file) throw new Error("Choose a file. The bytes stay in this tab.");
        const digest = fileDigest(new Uint8Array(await file.arrayBuffer()));
        subject = { digest, bindName: false, bindMedia: false, name: "", mediaType: "" };
      } else if (kind === "ai-approval") {
        const digest = fileDigest(new TextEncoder().encode(message));
        subject = { promptDigest: digest, modelId, outputDigest: digest };
      } else if (kind === "key-rotation") {
        subject = { oldKeyId: "00".repeat(32), algorithm: "ML-DSA-65", newPublicKey: "local", note: "Not a production recovery ceremony." };
      }
      const receipt = createReceipt({ profile, kind, message, subject });
      setReceiptText(JSON.stringify(receipt, null, 2));
      setNote("Cut in this tab. The private keys were not stored.");
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Cut refused.");
    } finally {
      setBusy("");
    }
  }

  function download() {
    const blob = new Blob([receiptText], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "qvitrn-receipt.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 sm:px-8" data-page="receipt">
      <header>
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Core · qvitrn-receipt@1 · offline after this page loads</p>
        <h1 className="mt-2 font-serif text-4xl sm:text-5xl">A receipt a stranger can check.</h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed">
          Two signature families are defense in depth, not a mathematical guarantee and not two-person approval. FIPS 204 defines ML-DSA. FIPS 205 defines SLH-DSA. This page does not call a wallet, a proof server, or a chain.
        </p>
        <p className="mt-2 max-w-2xl text-sm text-mist">
          {LIBRARY.name}@{LIBRARY.version}. Audit status recorded here: {LIBRARY.audit}. {LIBRARY.auditNote} Not certified. Not an independent review.
        </p>
      </header>

      <section className="grid gap-4 rounded-md border border-line-dark p-4" data-testid="receipt-cut">
        <label className="text-sm">
          Profile
          <select className="mt-1 block w-full border border-ink bg-transparent px-2 py-2 font-mono text-sm" value={profile} onChange={(event) => setProfile(event.target.value)}>
            {PROFILES_LIST.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </label>
        <p className="text-sm text-mist">{PROFILES[profile as keyof typeof PROFILES].reason}</p>
        <label className="text-sm">
          Kind
          <select className="mt-1 block w-full border border-ink bg-transparent px-2 py-2 font-mono text-sm" value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="statement">Statement</option>
            <option value="file">File</option>
            <option value="ai-approval">AI approval</option>
            <option value="key-rotation">Key rotation</option>
          </select>
        </label>
        <label className="text-sm">
          Message
          <textarea className="mt-1 block min-h-24 w-full border border-ink bg-transparent px-2 py-2 text-sm" value={message} onChange={(event) => setMessage(event.target.value)} />
        </label>
        {kind === "ai-approval" ? (
          <label className="text-sm">
            Model id (not provenance)
            <input className="mt-1 block w-full border border-ink bg-transparent px-2 py-2 font-mono text-sm" value={modelId} onChange={(event) => setModelId(event.target.value)} />
          </label>
        ) : null}
        {kind === "file" ? <input type="file" onChange={(event) => setFile(event.target.files?.[0] ?? null)} /> : null}
        {kind === "key-rotation" ? <p className="text-sm">This is not a production recovery ceremony. Other parties must check the file themselves. Do not upload a secret.</p> : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="min-h-11 rounded-md bg-[#e85d04] px-3 font-mono text-xs text-[#1a0d09] disabled:opacity-50" disabled={!!busy} onClick={() => void cut()}>
            {busy ? "Cutting…" : "Cut receipt"}
          </button>
          <button type="button" className="min-h-11 rounded-md border border-ink px-3 font-mono text-xs disabled:opacity-50" disabled={!receiptText} onClick={download}>
            Download JSON
          </button>
        </div>
        {note ? <p className="text-sm">{note}</p> : null}
      </section>

      <section data-testid="receipt-verify">
        <h2 className="font-serif text-3xl">Check a downloaded receipt</h2>
        <p className="mt-1 text-sm text-mist">Paste the JSON. This check does not contact the site. Chain status stays “not present” because this page does not ask a node.</p>
        <textarea className="mt-3 min-h-40 w-full border border-ink bg-transparent px-2 py-2 font-mono text-xs" value={receiptText} onChange={(event) => setReceiptText(event.target.value)} />
        {verdict ? (
          <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2" data-testid="receipt-statuses">
            <li className="border border-line px-3 py-2">Verdict: {verdict.verdict}</li>
            <li className="border border-line px-3 py-2">Structure: {verdict.statuses.structure}</li>
            <li className="border border-line px-3 py-2">Digest: {verdict.statuses.digest}</li>
            <li className="border border-line px-3 py-2">Identity: {verdict.identity}</li>
            <li className="border border-line px-3 py-2">AI provenance: {verdict.statuses.aiProvenance}</li>
            <li className="border border-line px-3 py-2">Chain anchor: {verdict.statuses.chainAnchor}</li>
            <li className="border border-line px-3 py-2">Expiry: {verdict.statuses.expiry} · skew 300 seconds</li>
            {Object.entries(verdict.statuses.signatures).map(([name, state]) => (
              <li key={name} className="border border-line px-3 py-2">{name}: {state}</li>
            ))}
          </ul>
        ) : null}
        {verdict && !verdict.ok ? <p className="mt-2 text-sm">{verdict.failures.join(" · ")}</p> : null}
        <p className="mt-2 text-sm">{verdict?.note}</p>
      </section>

      <section>
        <h2 className="font-serif text-3xl">What each Midnight feature does today</h2>
        <p className="mt-1 text-sm text-mist">Nothing here is removed. A tier is a label. Hedera and Starknet keep their own pages.</p>
        <div className="mt-4 grid gap-3">
          {INVENTORY.map((item) => (
            <article key={item.to + item.name} className="border border-line px-3 py-3">
              <p className="font-mono text-[11px] tracking-widest text-copper uppercase">{item.tier}</p>
              <h3 className="font-serif text-2xl"><a className="underline" href={item.to}>{item.name}</a></h3>
              <p className="mt-1 text-sm"><strong>Runs locally.</strong> {item.runsLocally}</p>
              <p className="mt-1 text-sm"><strong>Midnight anchor today.</strong> {item.midnightAnchor}</p>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
