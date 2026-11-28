import { useState } from "react";
import { checkSeal, sealBytes, type StarknetSeal } from "./seal";
import { StarknetAnchor } from "./rail-anchor";

const COPY: Record<string, { title: string; body: string; seed: string }> = {
  seal: { title: "Seal a file in this browser.", body: "Pick a file. This browser hashes every byte with SHA-384 and signs it with a fresh ML-DSA-65 key. Download the public seal. The file and the secret key never leave this tab.", seed: "" },
  vault: { title: "Seal a file's fingerprint. The bytes stay with you.", body: "Person 2 does not store or encrypt the file. It signs the file's SHA-384 so you can prove later that the file is unchanged.", seed: "" },
  stamp: { title: "Stamp a short text.", body: "The text never leaves this tab. A fresh ML-DSA-65 key signs its SHA-384. There is no QVUSD price on this seat.", seed: "I approved this text." },
  verify: { title: "Check a Person 2 seal file.", body: "Paste the JSON this desk downloaded. The browser rechecks the ML-DSA-65 signature and the statement. No wallet, no call to a server.", seed: "" },
  "action-guard": { title: "Seal the policy digest.", body: "Action Guard decides in this browser. This seat signs the decision digest with ML-DSA-65 and can anchor its statement on Sepolia.", seed: "action-guard policy on Starknet Sepolia" },
  recovery: { title: "Seal the rehearsal statement.", body: "Shares are rehearsed locally. This seat signs the rehearsal statement. It is not an account key and not a seed phrase.", seed: "recovery rehearsal on Starknet Sepolia" },
  demos: { title: "One seal covers the demo list.", body: "The demo names are the statement. Sign once in this browser; anchor the statement on Sepolia if you want a public timestamp.", seed: "Person 2 demo set on Starknet Sepolia" },
};

function download(name: string, text: string) {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Person 2 product page. Browser signature first; the Sepolia anchor is a separate, optional press. */
export function StarknetProduct({ kind }: { kind: string }) {
  const copy = COPY[kind] ?? { title: `${kind} on Starknet Sepolia`, body: "Sign the statement in this browser with ML-DSA-65.", seed: `${kind} on Starknet Sepolia` };
  const [text, setText] = useState(copy.seed);
  const [file, setFile] = useState<File | null>(null);
  const [seal, setSeal] = useState<StarknetSeal | null>(null);
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState<{ ok: boolean; detail: string } | null>(null);

  async function make() {
    setBusy(true);
    try {
      const bytes = file ? new Uint8Array(await file.arrayBuffer()) : new TextEncoder().encode(text);
      setSeal(sealBytes(kind, file ? file.name : kind, bytes));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-10" data-page={`starknet-${kind}`}>
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Person 2 · Starknet Sepolia · ML-DSA-65 in this browser</p>
        <h1 className="mt-1 font-serif text-4xl">{copy.title}</h1>
        <p className="mt-3 text-lg leading-relaxed">{copy.body}</p>
        {kind === "seal" || kind === "vault" ? (
          <p className="mt-2 text-sm text-muted">
            A hub receipt uses the same SHA-384. Drop the same file here to seal it on this seat. The Sepolia write is a separate Approval event on the desk token. It does not verify ML-DSA inside the chain.
          </p>
        ) : null}
      </header>
      {kind === "verify" ? (
        <>
          <textarea className="min-h-40 border border-line bg-paper p-3 font-mono text-xs" placeholder="Paste a qvitrn/starknet-seal@1 JSON file" onChange={(e) => setCheck(e.target.value.trim() ? checkSeal(e.target.value) : null)} data-testid="starknet-verify-input" />
          {check ? <p className={`text-sm ${check.ok ? "" : "text-seal"}`} data-testid="starknet-verify-result">{check.ok ? "PASS · " : "FAIL · "}{check.detail}</p> : null}
        </>
      ) : (
        <>
          {kind === "seal" || kind === "vault" ? <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} data-testid="starknet-file" /> : null}
          {kind !== "seal" && kind !== "vault" ? <textarea className="min-h-28 border border-line bg-paper p-3 text-sm" value={text} onChange={(e) => setText(e.target.value)} /> : null}
          <button type="button" className="w-fit rounded-md bg-seal px-4 py-2 font-mono text-xs uppercase text-seal-ink disabled:opacity-60" disabled={busy || ((kind === "seal" || kind === "vault") && !file)} onClick={() => void make()} data-testid="starknet-seal">
            {busy ? "Signing" : "Sign in this browser"}
          </button>
          {seal ? (
            <section className="border border-line p-3 text-sm" data-testid="starknet-seal-result">
              <p>ML-DSA-65 signed · {seal.signature.length / 2} byte signature · SHA-384 {seal.sha384.slice(0, 16)}…</p>
              <p className="mt-1 break-all font-mono text-xs">Statement {seal.statement}</p>
              <button type="button" className="mt-2 rounded-md border border-line px-3 py-2 font-mono text-xs uppercase" onClick={() => download(`${kind}-starknet-seal.json`, JSON.stringify(seal, null, 2))}>
                Download public seal
              </button>
            </section>
          ) : null}
          <StarknetAnchor kind={kind} label={kind} statement={seal?.statement} />
        </>
      )}
    </main>
  );
}
