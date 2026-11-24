import { useState } from "react";
// Person 1 only. Hedera and Starknet keep their own pages.
import { MidnightWallet } from "./wallet";
import { MidnightFileCabinet } from "./file-cabinet";
import { VaultRestore } from "./vault-restore";
import { RailAnchor } from "./rail-anchor";
import { BindingRecord, PreviewLimits } from "./binding";
import { prepareReceipt } from "@/lib/midnight/workflow.mjs";
import { epochCheck, epochSeal } from "@/lib/midnight/epoch.mjs";
import { compactCommitDigest, fiveLayers, sealFileText } from "@/lib/midnight/layers.mjs";
import { BIND_HASH_CELL } from "@/lib/midnight/commitment.mjs";
import systems from "@/lib/midnight/systems.json";

const COPY: Record<string, { title: string; body: string; seed: string }> = {
  seal: {
    title: "Seal the bytes in this browser.",
    body: "Pick files. This browser hashes every byte, then signs that list with a fresh ML-DSA-65 key and a fresh SLH-DSA-SHA2-128s key, wraps a one-epoch key with ML-KEM-768, and binds the public objects with a one-time SHA-256 chain. Download the public seal and hand it to anyone. The secret stays in this tab.",
    seed: "seal on Midnight Preview",
  },
  vault: {
    title: "Unlock with your key. The site does not hold it.",
    body: "Unlock is importing vault-keys.json into this browser. Lock removes that key from this browser only. Restore is importing the .qvault, then Open decrypts it here. There is no account on Vercel, and the operator cannot open the file. Store on Midnight is a separate act: the operator desk signs and pays, and the contract records the package hash, not the file.",
    seed: "vault on Midnight Preview",
  },
  stamp: {
    title: "Stamp the text in this browser.",
    body: "The text never leaves this tab. The epoch signs its SHA-384 with both families. There is no QVUSD price on this seat. The button spends 1 tNIGHT. It does not carry the digest.",
    seed: "stamp on Midnight Preview",
  },
  verify: {
    title: "Check a Midnight epoch file.",
    body: "Paste the JSON this desk downloaded. The check recomputes the statement, ML-DSA-65, SLH-DSA-SHA2-128s, and the hash chain. It does not need a wallet. The KEM secret is not in the file, so the wrap stays shut.",
    seed: "",
  },
  demos: {
    title: "One epoch covers the whole demo set.",
    body: "These names are the statement. The count is the list on this page, not a separate set of 24. Cut once. Both signature families and the hash chain have to hold. Each demo page on this seat is the same desk, with that demo's own statement, not a token charge.",
    seed: "",
  },
  "action-guard": {
    title: "The policy digest is an epoch.",
    body: "Action Guard still decides in this browser: a secret path is refused, and a changed byte is a different digest. FROST is a classical threshold signature, kept beside the category-5 pair. This seat seals the digest with both families and the one-time chain. The anchor spends tNIGHT and does not check those signatures.",
    seed: "action-guard policy on Midnight Preview",
  },
  recovery: {
    title: "Recovery material is an epoch.",
    body: "Shares can still be rehearsed locally. This seat seals the rehearsal statement with fresh keys. A later epoch does not open this epoch's wrap. This is not an account key and not a seed phrase.",
    seed: "recovery rehearsal on Midnight Preview",
  },
  swap: {
    title: "Seal a transfer intent. There is no token on this seat.",
    body: "Person 1 does not buy credit. Write the intent below. The epoch signs it with both families and wraps a fresh key. A Preview wallet transfer spends tNIGHT and does not carry the statement. The desk seal below does carry it. Neither is a swap or a balance.",
    seed: "transfer intent on Midnight Preview",
  },
  products: {
    title: "Midnight products are the epoch, not a credit balance.",
    body: "Every tool on Person 1 cuts a fresh dual-family seal in this browser. Both signatures have to verify. That is defense in depth, not a guarantee that every future attack fails, and not two-person approval. The Preview transfer spends tNIGHT. It is not an index of the statement.",
    seed: "products on Midnight Preview",
  },
  batch: {
    title: "Fold the lines, then seal the fold.",
    body: "One statement is the ordered lines. ML-DSA-65 and SLH-DSA-SHA2-128s both sign it. The hash chain binds those signatures. Changing one line changes the statement and both checks fail.",
    seed: "line one\nline two\nline three",
  },
  rollup: {
    title: "One root, then one membership line.",
    body: "The statement is the root you type and the line you claim. Both families sign that pair. This page does not post a token. A desk seal below puts the digest inside a signed Preview contract.",
    seed: "root claim on Midnight Preview",
  },
  segwit: {
    title: "The witness is the epoch signature itself.",
    body: "The ML-DSA-65 signature is 3,309 bytes and the SLH-DSA-SHA2-128s signature is 7,856 bytes. Both sit in the public JSON you download. Anyone rechecks them without calling this site.",
    seed: "witness on Midnight Preview",
  },
  consume: {
    title: "Mark a statement used.",
    body: "Type the digest you already checked. A new epoch signs that it was consumed. The same text can be cut again, and that is a different epoch with different keys. Nothing here spends a balance.",
    seed: "consumed on Midnight Preview",
  },
  fault: {
    title: "A missing line fails the chain.",
    body: "Put a line in the statement that was not in the set you meant to seal. After you cut, flip one hash-chain byte. That one chain fails and the other families still say what they say. A fault is a failed check, not a payment.",
    seed: "leaf-not-in-root",
  },
  jobbatch: {
    title: "Four job hashes, one epoch.",
    body: "The statement is the four digests. Both families sign the bundle. A 90/10 note can sit in the text. It is a signed note, not a payout.",
    seed: "job-a\njob-b\njob-c\njob-d",
  },
  escrow: {
    title: "Release needs two epochs, not one key.",
    body: "Write the holder line and the worker line. Cut an epoch. A second cut is a second set of keys. This page does not move value. It shows that one signature family is not the release.",
    seed: "holder line\nworker line",
  },
  tescrow: {
    title: "Two of three named lines.",
    body: "Name three signers. The statement is those names. One cut does not pretend to be a threshold ceremony. It seals the policy text with both families so a changed name fails verification.",
    seed: "signer-a\nsigner-b\nsigner-c",
  },
  tthreshold: {
    title: "Research note, sealed.",
    body: "A real FIPS 204 threshold signature is not what this cut produces. This cut seals the research statement so the note cannot be swapped later without breaking both families and the hash chain.",
    seed: "threshold research note on Midnight Preview",
  },
  ladder: {
    title: "Rungs are text. The seal is the epoch.",
    body: "Write the rungs. The epoch signs that list. There is no fast-rung payout on Person 1. Changing a rung changes the statement.",
    seed: "rung fast\nrung slow",
  },
  custody: {
    title: "One auditor pack, one epoch.",
    body: "Paste the receipt lines. One epoch covers the pack. The download is what an auditor recomputes. No account is required to check it.",
    seed: "receipt line",
  },
  guard: {
    title: "A lattice key is required on this seat.",
    body: "The statement names the spend. ML-DSA-65 has to verify or the epoch is not a pass. A hash-only forgery still fails the lattice check, and a lattice-only forgery still fails SLH-DSA.",
    seed: "guarded spend on Midnight Preview",
  },
  migrate: {
    title: "Bind the old note to a new lattice key.",
    body: "The new ML-DSA-65 key is generated inside this cut. The statement is the binding text. The public key is in the download. The secret is not.",
    seed: "key binding on Midnight Preview",
  },
  relay: {
    title: "Relay a sealed note, not a balance.",
    body: "Write who the note is for. The epoch signs it. Person 1 does not send a token. A Preview wallet transfer spends tNIGHT and does not carry the note.",
    seed: "note for the other desk",
  },
  "royalty-gate": {
    title: "A royalty note waits on a checkpoint line.",
    body: "The statement is the checkpoint text plus the royalty line. Both have to sit under the same epoch. There is no payout button on this seat.",
    seed: "checkpoint\nroyalty line",
  },
  desk: {
    title: "Sign the circuit result.",
    body: "The statement is the circuit note you type. Both families sign it. The browser does not claim a quantum device. provesHardware stays false.",
    seed: "bell pair rehearsal on Midnight Preview",
  },
  attest: {
    title: "Attest a header digest.",
    body: "Paste a block header hash. The epoch signs that string with both families. This page does not fetch a foreign chain and does not treat the header as value.",
    seed: "header digest",
  },
  auction2: {
    title: "Commit the bid, then seal the draw text.",
    body: "The bid text is hashed into the statement. You can cut before you reveal the line. A changed bid is a different statement. This is not a payment.",
    seed: "sealed bid",
  },
  "bridge-fraud": {
    title: "Two headers, one epoch, a conflict is just text.",
    body: "Put two header claims in the statement. The epoch freezes that pair. A third claim needs a new cut. Nothing here slashes a bond.",
    seed: "header A\nheader B",
  },
  cage: {
    title: "Re-check a sealed exit note.",
    body: "The statement is the exit text. Verification is the four checks below. There is no admin key on this page.",
    seed: "sealed exit",
  },
  offer: {
    title: "A whole statement, or no seal.",
    body: "Type the quote. The epoch either covers that exact text or you do not download it. Fractions and edits are different statements, not a rounded pass.",
    seed: "quote 100",
  },
  job: {
    title: "Seal the job: prompt, model, output hash.",
    body: "Those three lines are the statement. Both families sign them. The output bytes stay in this browser unless you put their hash in the text.",
    seed: "prompt\nmodel\noutput hash",
  },
  check: {
    title: "Check a text against an epoch file.",
    body: "Paste a downloaded epoch. The check tells you whether the statement, both signatures, and the hash chain still match. It does not ask a remote mirror.",
    seed: "",
  },
  models: {
    title: "This seat has one model: both families, every time.",
    body: "Person 1 does not switch down to a single signature. ML-DSA-65 and SLH-DSA-SHA2-128s are both required, plus the epoch wrap and the hash chain.",
    seed: "both families required",
  },
  timeline: {
    title: "A timeline is the epochs you download.",
    body: "This seat does not list an account's messages. Cut an epoch, download it, and the statement hex is the entry. The next cut is a new entry.",
    seed: "timeline entry",
  },
  card: {
    title: "A key card is this epoch's public keys.",
    body: "Cut once. The download holds the ML-DSA-65 public key, the SLH-DSA public key, the ML-KEM public key, and the hash-chain heads. Secrets stay in the tab.",
    seed: "key card",
  },
  build: {
    title: "The developer check is the same epoch file.",
    body: "A program can recompute the statement from the public JSON and verify both signatures and the hash chain. No endpoint on this seat returns a pass that the file itself does not support.",
    seed: "api statement",
  },
};

const DEMOS = ["batch", "rollup", "witness", "consume", "fault", "job-batch", "escrow", "threshold-escrow", "threshold-signature", "ladder", "custody", "spend-guard", "key-upgrade", "relay", "royalty", "desk", "attest", "fair-draw", "bridge", "cage", "quote", "stamp", "seal", "vault"];

const LINKS = [
  ["/midnight/seal", "Seal"],
  ["/midnight/vault", "Vault"],
  ["/midnight/verify", "Verify"],
  ["/midnight/stamp", "Stamp"],
  ["/midnight/demos", "Demos"],
  ["/midnight/swap", "Intent"],
  ["/midnight/action-guard", "Action Guard"],
  ["/midnight/recovery", "Recovery"],
  ["/midnight/start", "Start"],
];

type PublicSeal = ReturnType<typeof epochSeal>["publicSeal"];
type Live = ReturnType<typeof epochSeal>["live"];

export function MidnightProduct({ kind }: { kind: string }) {
  const copy = COPY[kind] ?? {
    title: "Seal this page in the browser.",
    body: "Person 1 cuts a fresh epoch over the text below. Both signature families have to verify. The hash chain binds them. The anchor above spends 1 tNIGHT. It does not carry this statement.",
    seed: `${kind} on Midnight Preview`,
  };
  const [text, setText] = useState(kind === "demos" ? DEMOS.join("\n") : copy.seed);
  const [fileName, setFileName] = useState("");
  const [seal, setSeal] = useState<PublicSeal | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pasted, setPasted] = useState<ReturnType<typeof prepareReceipt> | null>(null);
  const [receipt, setReceipt] = useState<ReturnType<typeof prepareReceipt> | null>(null);
  const [flip, setFlip] = useState("");

  async function cut() {
    setBusy(true);
    setError("");
    setPasted(null);
    setFlip("");
    const statement = text || copy.seed || `${kind} on Midnight Preview`;
    setTimeout(() => {
      try {
        const next = epochSeal(statement);
        setSeal(next.publicSeal);
        setLive(next.live);
        setReceipt(prepareReceipt(next.publicSeal));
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
    const blob = new Blob([sealFileText(seal)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `midnight-${kind}-epoch.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function checkPasted(raw: string) {
    try {
      const parsed = JSON.parse(raw);
      setPasted(prepareReceipt(parsed));
      setError("");
    } catch (cause) {
      setPasted(null);
      setError(cause instanceof Error ? cause.message : "That file is not an epoch receipt.");
    }
  }

  function breakOne(which: "lattice" | "slh" | "wots" | "kem") {
    if (!seal || !live) return;
    const result = epochCheck(seal, { kemSecret: live.kemSecret, sharedSecret: live.sharedSecret }, which);
    setFlip(
      which === "lattice"
        ? `Lattice byte flipped. ML-DSA-65 ${result.mlDsa65 ? "still passed" : "rejected"}. SLH-DSA ${result.slhDsaSha2_128s ? "still passed" : "rejected"}.`
        : which === "slh"
          ? `Hash-signature byte flipped. SLH-DSA ${result.slhDsaSha2_128s ? "still passed" : "rejected"}. ML-DSA-65 ${result.mlDsa65 ? "still passed" : "rejected"}.`
          : which === "wots"
            ? `One hash-chain byte flipped. WOTS ${result.wots ? "still passed" : `rejected (${result.wotsReason})`}.`
            : `KEM ciphertext byte flipped. Open ${result.mlKem768 ? "still matched" : "rejected"}. The statement no longer matches the downloaded ciphertext.`,
    );
  }

  const showCut = kind !== "verify" && kind !== "check" && kind !== "products";
  const system = (systems as { deskAddress?: string; systems: Array<{ id: string; name: string; sha256: string; tx?: string; block?: number; url?: string }> }).systems.find((row) => row.id === kind);
  const systemHash = system?.sha256 || "";
  const desk = (systems as { deskAddress?: string }).deskAddress || "";

  const brief = kind === "verify" || kind === "check"
    ? ["Check a downloaded epoch file in this browser.", "The JSON from a previous cut. No wallet.", "PASS or the family that failed. No Preview transaction."]
    : kind === "vault"
      ? ["Unlock with vault-keys.json, restore a .qvault, then open it in this browser.", "Both files, saved by you. No account. No wallet for the open.", "The decrypted file, if the key matches. Lock drops the key from this browser only. Store is separate and the desk pays."]
      : ["Cut a dual-family seal over the text or file hash below.", "Nothing outside this page for the cut. A wallet only if you later ask for a transfer.", "A downloadable public seal. Optional Preview transfer is separate and does not verify ML-DSA."];
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-8" data-page={`midnight-${kind}`}>
      <p className="font-mono text-xs tracking-widest text-copper uppercase">Midnight Preview · {kind}</p>
      <PreviewLimits />
      {systemHash ? (
        <p className="break-all font-mono text-xs">
          System evidence SHA-256 {systemHash}.{" "}
          {system?.tx && system.url ? (
            <>
              Preview listed this product at block {system.block}:{" "}
              <a className="underline" href={system.url} target="_blank" rel="noreferrer">0x{system.tx}</a>
              . The desk address {desk} paid that fee. Desk, not yours. It moved 1 raw unit of tNIGHT to itself. The statement hash is not a field inside that extrinsic. The full list is{" "}
              <a className="underline" href="/papers/midnight-executions.json">midnight-executions.json</a>.
            </>
          ) : (
            <>No indexed extrinsic is recorded for this product yet.</>
          )}
        </p>
      ) : null}
      <h1 className="font-serif text-4xl">{copy.title}</h1>
      <BindingRecord active={kind === "verify" || kind === "check" ? "browser-receipt" : "browser-receipt"} />
      <ul className="grid gap-2 text-sm sm:grid-cols-3">
        <li className="border border-line px-3 py-2"><strong>What this page does.</strong> {brief[0]}</li>
        <li className="border border-line px-3 py-2"><strong>What you need.</strong> {brief[1]}</li>
        <li className="border border-line px-3 py-2"><strong>What you get.</strong> {brief[2]}</li>
      </ul>
      <p className="text-lg leading-relaxed">{copy.body}</p>
      {kind === "vault" ? (
        <ul className="grid gap-2 text-sm" data-testid="vault-keep">
          <li className="border border-line px-3 py-2"><strong>Where is the file?</strong> In the .qvault you download. This website is not a copy.</li>
          <li className="border border-line px-3 py-2"><strong>What is on Midnight?</strong> A package hash, only if you press Store. Not the file. The desk pays in test tokens.</li>
          <li className="border border-line px-3 py-2"><strong>What do you keep?</strong> The .qvault and vault-keys.json, in two places. Losing either one can make the file unopenable.</li>
          <li className="border border-line px-3 py-2"><strong>If this site is gone?</strong> Use open-vault.mjs from the repository with those two files. Midnight cannot restore the file.</li>
        </ul>
      ) : null}
      {kind === "vault" ? <MidnightFileCabinet /> : null}
      {kind === "vault" ? <VaultRestore /> : null}
      {kind === "vault" ? (
        <section className="flex flex-col gap-3 border border-line p-3" data-testid="vault-wallet">
          <h2 className="font-serif text-2xl">Connect a Midnight Preview wallet</h2>
          <p className="text-sm">This is separate from the vault key above. Press Connect Lace or 1AM. If no extension is found, the button says so and nothing is sent. Do not paste a recovery phrase. A tNIGHT transfer from this wallet does not open the vault and does not pay the Store.</p>
          <MidnightWallet />
        </section>
      ) : null}
      {kind === "vault" ? <RailAnchor kind={kind} label={kind} statement={seal?.statement} /> : null}
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-line font-mono text-[11px] tracking-widest uppercase">
            <th className="py-2 pr-3">Layer</th>
            <th className="py-2 pr-3">What one break is not enough for</th>
            <th className="py-2">Size</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-line">
            <td className="py-2 pr-3">ML-DSA-65</td>
            <td className="py-2 pr-3">Forge if lattices hold</td>
            <td className="py-2 font-mono text-xs">3,309 byte signature</td>
          </tr>
          <tr className="border-b border-line">
            <td className="py-2 pr-3">SLH-DSA-SHA2-128s</td>
            <td className="py-2 pr-3">Forge if hashes hold, even if lattices fall</td>
            <td className="py-2 font-mono text-xs">7,856 byte signature</td>
          </tr>
          <tr className="border-b border-line">
            <td className="py-2 pr-3">ML-KEM-768</td>
            <td className="py-2 pr-3">Read this epoch's wrap without its secret</td>
            <td className="py-2 font-mono text-xs">1,088 byte ciphertext</td>
          </tr>
          <tr>
            <td className="py-2 pr-3">WOTS-SHA256</td>
            <td className="py-2 pr-3">Bind the public objects; SHA-256 steps only</td>
            <td className="py-2 font-mono text-xs">67 chains, one-time</td>
          </tr>
        </tbody>
      </table>
      <p className="text-sm text-muted">A forger has to break two different assumptions. A later leak of one epoch's wrap does not open the next epoch. This is not a new hardness assumption, and it is not a claim that every future attack fails. The cut itself is not a Midnight transaction. A published sample is <a className="underline" href="/papers/midnight-epoch.json">midnight-epoch.json</a>.</p>
      {kind === "products" ? (
        <ul className="flex flex-col gap-2">
          {LINKS.map(([to, label]) => (
            <li key={to}>
              <a href={to} className="font-serif text-xl underline">{label}</a>
            </li>
          ))}
        </ul>
      ) : null}
      {kind === "verify" || kind === "check" ? (
        <textarea className="min-h-40 border border-line bg-paper p-3 font-mono text-xs" placeholder="Paste midnight epoch JSON" onChange={(event) => checkPasted(event.target.value)} />
      ) : showCut ? (
        <>
          {kind === "seal" || kind === "vault" ? (
            <input type="file" onChange={(event) => void takeFile(event.target.files?.[0] ?? null)} />
          ) : null}
          <textarea className="min-h-28 border border-line bg-paper p-3 text-sm" value={text} onChange={(event) => setText(event.target.value)} />
          <button type="button" className="w-fit rounded-md bg-seal px-4 py-2 font-mono text-xs uppercase text-seal-ink disabled:opacity-60" data-testid="cut-epoch" disabled={busy} onClick={() => void cut()}>
            {busy ? "Cutting epoch" : "Cut epoch"}
          </button>
        </>
      ) : null}
      {fileName ? <p className="font-mono text-xs">{fileName}</p> : null}
      {error ? <p className="text-sm text-seal">{error}</p> : null}
      {seal ? (
        <section className="border border-line p-3 text-sm">
          <p>ML-DSA-65 {seal.mlDsa65.verified ? "verified" : "rejected"} · {seal.mlDsa65.signatureBytes} bytes</p>
          <p>SLH-DSA-SHA2-128s {seal.slhDsaSha2_128s.verified ? "verified" : "rejected"} · {seal.slhDsaSha2_128s.signatureBytes} bytes</p>
          <p>ML-KEM-768 ciphertext {seal.mlKem768.cipherTextBytes} bytes · secret stays in this tab</p>
          <p>WOTS {seal.wots.verified ? "verified" : "rejected"} · {seal.wots.hashes} SHA-256 steps</p>
          <p className="mt-2 break-all font-mono text-xs" data-testid="epoch-statement">Statement {seal.statement}</p>
          <p className="mt-2 break-all font-mono text-xs" data-testid="seal-json-sha256">Seal file SHA-256 {compactCommitDigest(seal)}</p>
          <p className="mt-2 text-sm">Application verification and the Compact binding are separate. A fresh cut is verified in this browser and is not a Preview transaction until a bindHash call is indexed. The indexed binding is cell {BIND_HASH_CELL.address}, call <a className="underline" href={`https://midnight-preview.subscan.io/extrinsic/0x${BIND_HASH_CELL.callTx}`}>block {BIND_HASH_CELL.callBlock}</a>. Sources: <a className="underline" href="/papers/bind-hash.compact">bind-hash.compact</a>, <a className="underline" href="/papers/midnight-epoch-statement-seal.json">the public receipt</a>, <a className="underline" href="/papers/midnight-binding.json">the binding record</a>. Network: Midnight Preview.</p>
          {receipt ? (
              <div className="mt-2 text-sm" data-testid="receipt-status">
                <p>Application: {receipt.application}. ML-DSA-65 {receipt.check.mlDsa65 ? "verified locally" : "rejected"}. SLH-DSA {receipt.check.slhDsaSha2_128s ? "verified locally" : "rejected"}.</p>
                <p>Midnight binding: {receipt.midnight}. {receipt.endToEnd ? "Confirmed on Preview." : "Not submitted. This is not an end-to-end confirmation."}</p>
                <p className="break-all font-mono text-xs">Expected binding {receipt.binding}</p>
              </div>
            ) : null}
          <dl className="mt-3 grid gap-2 text-sm" data-testid="midnight-layers">
            {(() => {
              const layers = fiveLayers(seal);
              const rows = [layers.browserSigns, layers.applicationVerifies, layers.compactCommits, layers.walletAuthorizes, layers.ledgerRecords];
              return rows.map((row) => (
                <div key={row.role} className="border border-line px-2 py-2">
                  <dt className="font-serif text-base">{row.role}</dt>
                  <dd className="mt-1">{row.note}</dd>
                </div>
              ));
            })()}
          </dl>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="rounded-md border border-line px-3 py-2 font-mono text-xs uppercase" onClick={download}>Download public seal</button>
            <button type="button" className="rounded-md border border-line px-3 py-2 font-mono text-xs uppercase" onClick={() => {
              const layers = fiveLayers(seal);
              const blob = new Blob([JSON.stringify(layers, null, 2)], { type: "application/json" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = "midnight-layers.json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}>Download five-layer pattern</button>
            <button type="button" className="rounded-md border border-line px-3 py-2 font-mono text-xs uppercase" onClick={() => {
              if (!receipt?.evidence) return;
              const blob = new Blob([JSON.stringify(receipt.evidence, null, 2)], { type: "application/json" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = "midnight-binding-evidence.json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}>Download binding evidence</button>
          </div>
          <p className="mt-2 text-sm">The browser verifies the receipt. Compact recomputes the binding of the file hash and the statement. A tNIGHT transfer does neither. Action Guard on this seat is a demo desk, not production merge enforcement.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="rounded-md border border-line px-2 py-1 font-mono text-[11px]" onClick={() => breakOne("lattice")}>Flip lattice byte</button>
            <button type="button" className="rounded-md border border-line px-2 py-1 font-mono text-[11px]" onClick={() => breakOne("slh")}>Flip hash-signature byte</button>
            <button type="button" className="rounded-md border border-line px-2 py-1 font-mono text-[11px]" onClick={() => breakOne("kem")}>Flip KEM byte</button>
            <button type="button" className="rounded-md border border-line px-2 py-1 font-mono text-[11px]" onClick={() => breakOne("wots")}>Flip chain byte</button>
          </div>
          {flip ? <p className="mt-2 text-sm">{flip}</p> : null}
          <p className="mt-2 text-muted">{seal.claims.isNot}</p>
        </section>
      ) : null}
      {pasted ? (
        <section className="border border-line p-3 text-sm" data-testid="verify-split">
          <p>Application verification: {pasted.application}. {pasted.ok ? "ML-DSA-65 and SLH-DSA verified locally." : "Rejected. No binding is treated as a receipt."}</p>
          <p>Midnight binding verification: {pasted.midnight}. {pasted.endToEnd ? "Expected binding matches the indexed Preview read-back." : "Not confirmed on Preview."}</p>
          {pasted.binding ? <p className="break-all font-mono text-xs">Expected binding {pasted.binding}</p> : null}
        </section>
      ) : null}
      {kind !== "vault" ? (
        <section className="flex flex-col gap-3 border border-line p-3">
          <h2 className="font-serif text-2xl">Optional Preview wallet</h2>
          <p className="text-sm">The cut above does not need this. Connect only if you want a 1-unit tNIGHT self-transfer from your own wallet. That transfer does not carry the statement and does not verify the signatures. The desk seal below is separate: it signs the statement and puts it inside a Preview contract.</p>
          <MidnightWallet statement={seal?.statement} />
          <RailAnchor kind={kind} label={kind} statement={seal?.statement} />
        </section>
      ) : null}
    </main>
  );
}
