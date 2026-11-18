import { useState } from "react";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { classicRef, createCat5Signer, makeCat5, makeHybrid, verifyCat5, verifyClassic, verifyHybrid } from "@/lib/models/models.mjs";
import { classicFromSequence, mirrorClassicCheck } from "@/lib/models/mirror-check.mjs";
import { ledgerTrust } from "@/lib/trust/anchor.mjs";
import { verifySealHybrid } from "@/lib/models/seal-hybrid.mjs";
import { ModelSelector } from "./model-selector";
import { useModel } from "./use-model";

type Seal = { sequence: string | number; root: string; keyId?: string } | null | undefined;

function download(name: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function parse(text: string): Record<string, unknown> | null {
  if (!text.trim()) return null;
  return JSON.parse(text);
}

/**
 * The verifier's trust. With a witness-topic anchor sequence, the owner fingerprint is read from the ledger
 * ("ledger-pinned"). Otherwise the owner fingerprint must come from the signer by another path ("pinned").
 * No trust-root file at all: undefined, and a pass is "self-consistent only".
 */
async function resolveTrust(text: string, fingerprint: string, anchor: string): Promise<{ root: unknown; ownerFingerprint: string } | undefined> {
  const loaded = parse(text);
  if (!loaded) return undefined;
  const root = loaded.trustRoot ?? loaded.root ?? loaded;
  if (anchor.trim()) {
    const got = await ledgerTrust(root, { seq: anchor.trim() });
    if (!got.ok) throw new Error(`Ledger anchor refused: ${got.detail}`);
    return got.trust;
  }
  const owner = fingerprint.trim();
  if (!owner) throw new Error("Give the witness-topic anchor sequence, or paste the owner fingerprint you got from the signer (not the one in the file).");
  return { root, ownerFingerprint: owner };
}

const box = "mt-1 min-h-16 w-full border border-line bg-paper p-2 font-mono text-xs";
const btn = "min-h-11 border border-line px-3 font-mono text-xs disabled:opacity-40";

/**
 * Model selector plus the extra steps the picked model adds to this page.
 * Classic leaves the page as it is. New, Both, and Hybrid add a category-5 pair; Hybrid binds it to a ledger seal.
 */
export function ModelPanel({ where, seal, digest }: { where: string; seal?: Seal; digest?: string | null }) {
  const [model] = useModel();
  const [text, setText] = useState("");
  const [seq, setSeq] = useState("");
  const [pairText, setPairText] = useState("");
  const [trustText, setTrustText] = useState("");
  const [fingerprint, setFingerprint] = useState("");
  const [anchor, setAnchor] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const sequence = seq.trim() || (seal ? String(seal.sequence) : "");

  const subjectDigest = () => digest || (text ? bytesToHex(sha384(new TextEncoder().encode(text))) : "");

  async function run(label: string, work: () => Promise<string>) {
    setBusy(label);
    setNote("");
    try {
      setNote(await work());
    } catch (error) {
      setNote(error instanceof Error ? error.message : "refused");
    } finally {
      setBusy("");
    }
  }

  const makePair = () =>
    run("pair", async () => {
      const d = subjectDigest();
      if (!d) return "Type some text first, or use this page's own file digest.";
      await new Promise((r) => setTimeout(r, 0));
      const signer = createCat5Signer();
      const pair = makeCat5(signer, { digest: d });
      download("qv-cat5-pair.json", pair);
      download("qv-cat5-trust-root.json", { ...signer.trust, note: "Public. Send the owner fingerprint by another path; a fingerprint read from this file proves nothing." });
      return `Category-5 pair made over SHA-384 ${d.slice(0, 16)}… Owner fingerprint: ${signer.trust.ownerFingerprint}. The signing keys were made in this tab and are not kept.`;
    });

  const checkPair = () =>
    run("check-pair", async () => {
      const pair = parse(pairText);
      if (!pair) return "Paste a qv-cat5 pair first.";
      const d = subjectDigest();
      const verdict = verifyCat5(pair, await resolveTrust(trustText, fingerprint, anchor), d ? { digest: d } : undefined);
      return `${verdict.ok ? "PASS" : "FAIL"}: ${verdict.detail}`;
    });

  const checkClassicHalf = () =>
    run("classic", async () => {
      if (!sequence) return "Give a ledger sequence (for example from /verify).";
      const found = await classicFromSequence(sequence);
      if (!found.ok) return `Classic FAIL: ${found.detail}`;
      const verdict = await verifyClassic(classicRef({ sequence, root: String(found.root) }), mirrorClassicCheck());
      return `Classic ${verdict.ok ? "PASS" : "FAIL"}: ${verdict.detail}. Root ${String(found.root).slice(0, 16)}…`;
    });

  const makeHybridReceipt = () =>
    run("hybrid", async () => {
      if (!sequence) return "Hybrid needs a classic seal already on the ledger. Give its sequence, or seal on /seal first.";
      const found = await classicFromSequence(sequence);
      if (!found.ok) return `No hybrid: the classic seal at #${sequence} did not verify (${found.detail}).`;
      if (seal?.root && String(seal.sequence) === sequence && seal.root !== found.root) return "No hybrid: this page's seal root differs from the ledger.";
      const made = makeHybrid(classicRef({ sequence, root: String(found.root), keyId: found.keyId }));
      if (!made.ok || !made.receipt || !made.trust) return made.detail ?? "refused";
      download("qv-hybrid-receipt.json", made.receipt);
      download("qv-hybrid-trust-root.json", { ...made.trust, note: "Public. Send the owner fingerprint by another path." });
      return `Hybrid receipt made: ML-DSA-65 seal #${sequence} (checked on the mirror just now) bound to a category-5 pair. Owner fingerprint: ${made.trust.ownerFingerprint}.`;
    });

  const checkHybridReceipt = () =>
    run("check-hybrid", async () => {
      const receipt = parse(pairText);
      if (!receipt) return "Paste a qv-hybrid receipt first.";
      if (receipt.type === "qv-hybrid@2") {
        const sealed = await verifySealHybrid(receipt);
        return `${sealed.ok ? "PASS" : "FAIL"} (${sealed.assurance}) · classic: ${sealed.classic.ok ? "pass" : "fail"} (${sealed.classic.detail}) · category-5: ${sealed.cat5.ok ? "pass" : "fail"} (${sealed.cat5.detail})`;
      }
      const verdict = await verifyHybrid(receipt, { trust: await resolveTrust(trustText, fingerprint, anchor), checkClassic: mirrorClassicCheck() });
      return `${verdict.ok ? "PASS" : "FAIL"} · classic: ${verdict.classic.ok ? "pass" : "fail"} (${verdict.classic.detail}) · category-5: ${verdict.cat5.ok ? "pass" : "fail"} (${verdict.cat5.detail})`;
    });

  const loadSample = () =>
    run("sample", async () => {
      const res = await fetch("/tools/samples/model-sample.json", { cache: "no-store" });
      if (!res.ok) return `Sample not found (HTTP ${res.status}).`;
      const sample = await res.json();
      setText(sample.text);
      setPairText(JSON.stringify(model === "hybrid" ? sample.hybrid : sample.pair, null, 2));
      setTrustText(JSON.stringify(sample.trustRoot, null, 2));
      setAnchor(String(sample.anchor.sequence));
      setFingerprint("");
      if (model === "hybrid" || model === "both") setSeq(String(sample.hybrid.classic.ledger.sequence));
      return `Loaded the published sample. Its trust root is announced at ${sample.anchor.topic}#${sample.anchor.sequence}; press Check to verify it against the ledger.`;
    });

  const loadSealedSample = () =>
    run("sealed-sample", async () => {
      const res = await fetch("/tools/samples/hybrid-seal-sample.json", { cache: "no-store" });
      if (!res.ok) return `Sample not found (HTTP ${res.status}).`;
      const sample = await res.json();
      setPairText(JSON.stringify(sample.receipt));
      setTrustText("");
      setAnchor("");
      setFingerprint("");
      setSeq(String(sample.receipt.seal.sequence));
      return `Loaded the seal-time sample (qv-hybrid@2, seal #${sample.receipt.seal.sequence}). Press Check hybrid receipt.`;
    });

  const label = (id: string, idle: string) => (busy === id ? "Working…" : idle);
  const pairInputs = (
    <>
      <label className="mt-2 block font-mono text-xs">
        {model === "hybrid" ? "Hybrid receipt JSON" : "Pair JSON"}
        <textarea className={box} value={pairText} onChange={(e) => setPairText(e.target.value)} data-testid={`model-pair-${where}`} />
      </label>
      <label className="mt-2 block font-mono text-xs">
        Trust root JSON (optional; without it a pass is self-consistent only)
        <textarea className={box} value={trustText} onChange={(e) => setTrustText(e.target.value)} data-testid={`model-trust-${where}`} />
      </label>
      <label className="mt-2 block font-mono text-xs">
        Witness-topic anchor sequence (optional; reads the owner fingerprint from the ledger)
        <input className="mt-1 min-h-11 w-full border border-line bg-paper px-2 font-mono text-xs" inputMode="numeric" placeholder="e.g. 1277" value={anchor} onChange={(e) => setAnchor(e.target.value.replace(/[^0-9]/g, ""))} data-testid={`model-anchor-${where}`} />
      </label>
      <label className="mt-2 block font-mono text-xs">
        Or the owner fingerprint, from the signer by another path
        <input className="mt-1 min-h-11 w-full border border-line bg-paper px-2 font-mono text-xs" value={fingerprint} onChange={(e) => setFingerprint(e.target.value)} data-testid={`model-fp-${where}`} />
      </label>
    </>
  );

  return (
    <section className="mt-4" data-testid={`model-panel-${where}`}>
      <ModelSelector where={where} />
      {model === "classic" ? (
        <p className="mt-2 text-xs text-muted">Classic: this page works exactly as it always has.</p>
      ) : (
        <div className="mt-2 border border-line px-3 py-2">
          {(model === "new" || model === "both") && (
            <>
              <p className="text-sm">
                {model === "both" ? "Both: run the classic step on this page as usual, and make a separate category-5 pair here. Each gets its own verdict." : "New: a category-5 pair over a SHA-384 digest. No ledger, no fee."}
              </p>
              {!digest && (
                <label className="mt-2 block font-mono text-xs">
                  Text to sign
                  <textarea className={box} value={text} onChange={(e) => setText(e.target.value)} data-testid={`model-text-${where}`} />
                </label>
              )}
              {digest && <p className="mt-2 font-mono text-xs">Signing this page's digest {digest.slice(0, 24)}…</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={btn} disabled={!!busy} onClick={makePair}>{label("pair", "Make category-5 pair")}</button>
                <button type="button" className={btn} disabled={!!busy} onClick={checkPair}>{label("check-pair", "Check pair")}</button>
                {model === "both" && <button type="button" className={btn} disabled={!!busy} onClick={checkClassicHalf}>{label("classic", "Check classic seal on the mirror")}</button>}
              </div>
            </>
          )}
          {model === "hybrid" && (
            <>
              <p className="text-sm">Hybrid: one receipt that binds a ledger-pinned ML-DSA-65 seal to a category-5 pair. It passes only when the mirror confirms the seal and both category-5 signatures verify. On /seal the pair is signed before the seal and sealed with your files (qv-hybrid@2), so it existed at seal time. Here, a receipt binds a new pair to a seal that already exists (qv-hybrid@1).</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={btn} disabled={!!busy} onClick={makeHybridReceipt}>{label("hybrid", "Make hybrid receipt")}</button>
                <button type="button" className={btn} disabled={!!busy} onClick={checkHybridReceipt}>{label("check-hybrid", "Check hybrid receipt")}</button>
              </div>
            </>
          )}
          {(model === "hybrid" || model === "both") && (
            <label className="mt-2 block font-mono text-xs">
              Ledger sequence of the classic seal{seal ? ` (this page: #${seal.sequence})` : ""}
              <input className="mt-1 min-h-11 w-full border border-line bg-paper px-2 font-mono text-xs" inputMode="numeric" placeholder="e.g. 1156" value={seq} onChange={(e) => setSeq(e.target.value.replace(/[^0-9]/g, ""))} data-testid={`model-seq-${where}`} />
            </label>
          )}
          {pairInputs}
          <div className="mt-2">
            <button type="button" className={btn} disabled={!!busy} onClick={loadSample}>{label("sample", "Load the published sample")}</button>
            {model === "hybrid" && <button type="button" className={`${btn} ml-2`} disabled={!!busy} onClick={loadSealedSample}>{label("sealed-sample", "Load the seal-time sample")}</button>}
          </div>
          {note && (
            <p className="mt-2 break-words text-sm" data-testid={`model-note-${where}`}>
              {note}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
