import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { RecoveryPage } from "@/components/recovery/page";
import { ActionGuardPage } from "@/components/actionguard/page";
import { StarknetProduct } from "../product";

export const STARKNET_DEMOS: [string, string][] = [
  ["batch", "Fold several lines into one statement and sign it once."],
  ["escrow", "Sign the holder line and the worker line together. No value moves."],
  ["job", "Sign the prompt, model and output hash. The output bytes stay here."],
  ["guard", "Sign a spend text. A changed character fails the check."],
  ["offer", "Sign the exact quote text. An edit is a different statement."],
  ["custody", "Sign the auditor lines. The download is what gets rechecked."],
];

const STEPS = [
  ["1. This seat", "Person 2 is Starknet Sepolia. Nothing here is mainnet."],
  ["2. Sign", "Open Start or Seal. A fresh ML-DSA-65 key signs in this browser. Download the public seal."],
  ["3. Anchor (optional)", "Press Anchor on Sepolia. This browser signs the statement with ML-DSA-65, the server verifies it, and the desk account writes the statement and a hash of your browser's ML-DSA-65 signature as two readable Approval events on its Sepolia test rail. No token moves. Live writes need the Person 2 desk code. Success is a Voyager link."],
  ["4. Check", "Paste the seal into Verify. The signature is rechecked in the browser, with no wallet."],
  ["5. Limit", "This seat does not pay a faucet and does not ask you to install an extension. The Sepolia transaction is signed with the desk's ordinary key, not ML-DSA."],
] as const;

export function StarknetHomePage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-4 py-10 sm:px-8" data-page="home">
      <section className="flex flex-col gap-5" data-testid="home-hero">
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase" data-testid="home-chain">Person 2 · Starknet Sepolia · not mainnet</p>
        <h1 className="max-w-3xl font-serif text-4xl leading-[1.05] sm:text-6xl">Sign in this browser. Timestamp the statement on Sepolia.</h1>
        <p className="max-w-2xl text-lg leading-relaxed text-foam sm:text-xl">
          Person 2 signs your file's SHA-384 with a fresh ML-DSA-65 key in this tab. If you want a public timestamp, this browser signs the seal's statement and the desk account writes the statement and a hash of your browser's ML-DSA-65 signature as two readable Approval events on its Sepolia test rail. No token moves.
        </p>
        <div className="flex flex-wrap gap-3" data-testid="home-ctas">
          <Link to="/starknet/seal" className="rounded-md bg-[#e85d04] px-5 py-3 font-mono text-sm text-[#1a0d09] no-underline">Seal a file</Link>
          <Link to="/starknet/verify" className="rounded-md border border-[#e85d04] px-5 py-3 font-mono text-sm text-[#ffb072] no-underline">Verify a seal (free)</Link>
        </div>
        <p className="font-mono text-xs text-mist">
          New here? <Link to="/starknet/start" className="underline">Start on Starknet Sepolia</Link> · <Link to="/starknet/guide" className="underline">Steps for Person 2</Link>
        </p>
      </section>
    </main>
  );
}

export function StarknetStartPage() {
  return (
    <>
      <div className="mx-auto w-full max-w-3xl px-4 pt-6" data-page="start">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Start · Person 2</p>
        <p className="mt-2 text-sm">Type a line, sign it here, then optionally anchor it. A browser Starknet wallet is not required; the desk account submits.</p>
      </div>
      <StarknetProduct kind="stamp" />
    </>
  );
}

export function StarknetGuidePage() {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-8" data-page="guide">
      <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase" data-testid="guide-chain">Person 2 · Starknet Sepolia</p>
      <h1 className="mt-2 font-serif text-4xl sm:text-5xl">Steps for Person 2 on Starknet Sepolia.</h1>
      <ol className="mt-6 flex flex-col gap-3" data-testid="guide-steps">
        {STEPS.map(([title, body]) => (
          <li key={title} className="rounded-lg border border-line-dark px-3 py-3">
            <p className="font-serif text-xl">{title}</p>
            <p className="mt-1 text-sm leading-6">{body}</p>
          </li>
        ))}
      </ol>
      <ul className="mt-8 grid gap-2 font-mono text-sm sm:grid-cols-2" data-testid="task-map">
        <li><Link to="/starknet/start">Run one Sepolia desk action</Link></li>
        <li><Link to="/starknet/rails">See the Sepolia hashes Voyager listed</Link></li>
        <li><Link to="/starknet/action-guard">Run Action Guard without GitHub</Link></li>
        <li><Link to="/starknet/recovery">Rehearse recovery locally</Link></li>
      </ul>
    </main>
  );
}

export function StarknetProductsPage() {
  const tools: [string, string, string][] = [
    ["/starknet/seal", "Seal files", "Hash every byte and sign it with ML-DSA-65 in this browser."],
    ["/starknet/vault", "Vault", "Sign a file's fingerprint. The bytes stay on your machine."],
    ["/starknet/verify", "Verify", "Paste a Person 2 seal and recheck it. No wallet."],
    ["/starknet/stamp", "Stamp", "Sign a short text in this tab."],
  ];
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 sm:px-8" data-page="products">
      <header>
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Products · Person 2 · Starknet Sepolia</p>
        <h1 className="mt-2 font-serif text-4xl sm:text-5xl">Sign here. Anchor on Sepolia if you want.</h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed">There is no price on this seat. Signing is free and local. A Sepolia anchor is optional and rate-limited.</p>
      </header>
      <div className="grid gap-3 sm:grid-cols-2">
        {tools.map(([to, name, line]) => (
          <article key={to} className="flex flex-col rounded-lg border border-line-dark bg-panel p-4" data-hub-card={to}>
            <h2 className="font-serif text-2xl">{name}</h2>
            <p className="mt-2 flex-1 text-sm leading-relaxed">{line}</p>
            <Link to={to} className="mt-4 w-fit rounded-md bg-[#e85d04] px-4 py-2 font-mono text-xs text-[#1a0d09] no-underline">Open</Link>
          </article>
        ))}
      </div>
    </main>
  );
}

export function StarknetDemosPage() {
  const [kind, setKind] = useState(STARKNET_DEMOS[0][0]);
  return (
    <>
      <div className="mx-auto w-full max-w-3xl px-4 pt-6" data-page="demos">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Demos · Person 2 · {STARKNET_DEMOS.length}</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {STARKNET_DEMOS.map(([k, line]) => (
            <button key={k} type="button" className={`rounded-lg border p-3 text-left text-sm ${k === kind ? "border-[#e85d04]" : "border-line-dark"}`} onClick={() => setKind(k)} data-hub-card={k}>
              <span className="font-serif text-xl">{k}</span>
              <span className="mt-1 block">{line}</span>
            </button>
          ))}
        </div>
      </div>
      <StarknetProduct key={kind} kind={kind} />
    </>
  );
}

export function StarknetSwapPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-10" data-page="swap">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">Person 2 · Starknet Sepolia</p>
      <h1 className="font-serif text-4xl">This seat has no token swap.</h1>
      <p className="text-sm">The Sepolia test rail is a desk-owned contract used only for readable Approval-event records. It is not sold here. <Link className="underline" to="/starknet/rails">See its address</Link>.</p>
    </main>
  );
}

export function StarknetRecoveryPage() {
  return (
    <>
      <div className="mx-auto w-full max-w-5xl px-4 pt-6" data-page="recovery">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Recovery Lab · Person 2 · rehearsal</p>
        <h2 className="mt-1 font-serif text-3xl">Rehearse a lost key. This does not restore a wallet.</h2>
        <p className="mt-2 text-sm">It does not recover a Starknet account key or seed phrase. Nothing goes to Sepolia unless you press the anchor button in the seal below.</p>
      </div>
      <RecoveryPage models={false} />
      <StarknetProduct kind="recovery" />
    </>
  );
}

export function StarknetActionGuardPage() {
  return (
    <>
      <div className="mx-auto w-full max-w-5xl px-4 pt-6" data-page="action-guard">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Action Guard · Person 2 · Starknet Sepolia</p>
        <h2 className="mt-1 font-serif text-3xl">A synthetic demo, and a separate repository desk.</h2>
        <p className="mt-3 text-sm">
          The synthetic buttons never call GitHub. Your repository desk opens at <Link className="underline" to="/action-guard/desk/starknet">/action-guard/desk/starknet</Link>; it writes Starknet Sepolia only.
        </p>
      </div>
      <ActionGuardPage chain="starknet" />
    </>
  );
}
