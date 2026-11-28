import { Link } from "@tanstack/react-router";
import { RecoveryPage } from "@/components/recovery/page";
import { ActionGuardPage } from "@/components/actionguard/page";
import { MidnightProduct } from "../product";
import { RailAnchor } from "../rail-anchor";
import { MIDNIGHT_DEMOS } from "../pages-list";
import { BindingRecord } from "../binding";

const NAMES: Record<string, string> = {
  batch: "Batch", rollup: "Rollup", segwit: "Witness", consume: "Consume", fault: "Fault", jobbatch: "Job batch", escrow: "Escrow",
  tescrow: "Threshold escrow", tthreshold: "T-threshold note", ladder: "Ladder", custody: "Custody pack", guard: "Guard", migrate: "Migrate",
  relay: "Relay", "royalty-gate": "Royalty gate", desk: "Desk circuit", attest: "Header attest", auction2: "Sealed auction",
  "bridge-fraud": "Bridge fraud", cage: "Lattice cage", offer: "Offer", job: "AI job receipt", check: "Check", models: "Models",
  timeline: "Timeline", card: "Key card", build: "Developer notes",
};

export function MidnightProductsPage() {
  const tools: [string, string, string][] = [
    ["/midnight/seal", "Seal files", "Prove a fingerprint. Seal does not encrypt or store the file."],
    ["/midnight/vault", "Vault", "Encrypt up to 8 MiB into a .qvault you download. Midnight may record the package hash, not the file."],
    ["/midnight/verify", "Verify", "Paste an epoch file and recheck every signature. No wallet."],
    ["/midnight/stamp", "Stamp", "Sign a short text in this tab. The text never leaves it."],
    ["/midnight/receipt", "Portable receipt", "Make or check a receipt that works offline."],
    ["/midnight/membership", "Membership", "Enroll an allowlist and prove once. Circuit not deployed."],
  ];
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 sm:px-8" data-page="products">
      <header>
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Products · Person 1 · Midnight Preview</p>
        <h1 className="mt-2 font-serif text-4xl sm:text-5xl">Four objects. This page names each one.</h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed">Midnight Preview technical demo — testnet, unaudited, not production enforcement. Seal proves a fingerprint and does not encrypt the file. Vault encrypts up to 8 MiB in this browser; you keep the .qvault and the key file. A Midnight record, if you ask for one, is the package hash, paid by the desk in test tokens. The file does not leave for the desk. A hub receipt hash is not stored here unless a separate Preview record is made. The Compact contract does not verify ML-DSA.</p>
      </header>
      <BindingRecord />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {tools.map(([to, name, line]) => (
          <article key={to} className="flex flex-col rounded-lg border border-line-dark bg-panel p-4" data-hub-card={to}>
            <p className="font-mono text-[11px] tracking-widest text-signal uppercase">Free · browser</p>
            <h2 className="mt-1 font-serif text-2xl">{name}</h2>
            <p className="mt-2 flex-1 text-sm leading-relaxed">{line}</p>
            <Link to={to} className="mt-4 w-fit rounded-md bg-[#e85d04] px-4 py-2 font-mono text-xs text-[#1a0d09] no-underline">Open</Link>
          </article>
        ))}
      </div>
    </main>
  );
}

export function MidnightDemosPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 sm:px-8" data-page="demos">
      <header>
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Demos · {MIDNIGHT_DEMOS.length} · Person 1</p>
        <h1 className="mt-2 font-serif text-4xl sm:text-5xl">Pick a mechanism. This browser seals it.</h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed">Opening a demo cuts an epoch on that page, in this browser. A wallet is not required for the cut. The Compact contract stores the 32-byte statement. The source is public at <a className="underline" href="/papers/epoch-commit.compact">epoch-commit.compact</a>. A Preview transfer is optional and does not verify the signatures.</p>
      </header>
      <RailAnchor kind="demos" label={`${MIDNIGHT_DEMOS.length} demos`} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {MIDNIGHT_DEMOS.map((kind) => (
          <a key={kind} href={`/midnight/${kind}`} className="rounded-lg border border-line-dark bg-panel p-4 no-underline hover:border-[#e85d04]" data-hub-card={`/midnight/${kind}`}>
            <p className="font-mono text-[11px] tracking-widest text-mist uppercase">Epoch</p>
            <p className="mt-1 font-serif text-2xl text-[#ffb072]">{NAMES[kind] ?? kind}</p>
            <p className="mt-1 text-sm text-foam">Cut a dual-family epoch over this demo. No token on this seat.</p>
          </a>
        ))}
      </div>
    </main>
  );
}

export function MidnightSwapPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-10" data-page="swap">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">Midnight Preview</p>
      <h1 className="font-serif text-4xl">This seat has no token swap.</h1>
      <ul className="grid gap-2 text-sm sm:grid-cols-3">
        <li className="border border-line px-3 py-2"><strong>What this page does.</strong> It tells you this seat does not sell a token.</li>
        <li className="border border-line px-3 py-2"><strong>What you need.</strong> Nothing. A Preview wallet only if you later ask for a transfer.</li>
        <li className="border border-line px-3 py-2"><strong>What you get.</strong> The epoch tools on Seal and Membership. A sealed intent below.</li>
      </ul>
      <MidnightProduct kind="swap" />
    </main>
  );
}

export function MidnightRecoveryPage() {
  return (
    <>
      <div className="mx-auto w-full max-w-5xl px-4 pt-6" data-page="recovery">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Recovery Lab · Person 1 · rehearsal</p>
        <h2 className="mt-1 font-serif text-3xl">Rehearse a lost key. This does not open a .qvault.</h2>
        <ul className="mt-3 list-disc pl-5 text-sm">
          <li>This lab does not restore a sealed file. A .qvault opens on the vault page with vault-keys.json, or with the offline opener if the site is gone.</li>
          <li>It does not recover a Lace or 1AM phrase, and it never asks for one.</li>
          <li>The buttons below are a same-tab rehearsal. One share does not open the synthetic file. Two shares do. This is not three separate devices. The 45-case run is a self-test, not an audit.</li>
        </ul>
        <p className="mt-3 text-sm">The seal button asks the Midnight desk to record this rehearsal's digest. That record is not the file, and it does not open a wrap. The desk pays. Your wallet does not.</p>
        <RailAnchor kind="recovery" label="Recovery rehearsal digest" />
      </div>
      <RecoveryPage models={false} />
    </>
  );
}

export function MidnightActionGuardPage() {
  return (
    <>
      <div className="mx-auto w-full max-w-5xl px-4 pt-6" data-page="action-guard">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Action Guard · Person 1 · Midnight Preview</p>
        <h2 className="mt-1 font-serif text-3xl">A synthetic demo, and a separate repository desk.</h2>
        <p className="mt-3 text-sm">
          The synthetic buttons never call GitHub. Your repository desk opens at <Link className="underline" to="/action-guard/desk/midnight">/action-guard/desk/midnight</Link>; it writes Midnight Preview only. A live seal there deploys one Preview contract whose state is the seal JSON.
        </p>
        <RailAnchor kind="action-guard" label="Action Guard digest" />
      </div>
      <ActionGuardPage chain="midnight" />
    </>
  );
}

export function MidnightDemoPage({ kind }: { kind: string }) {
  return (
    <>
      <p className="mx-auto w-full max-w-3xl px-4 pt-6 text-sm" data-midnight-boundary={kind}>
        {NAMES[kind] ?? kind} on Midnight Preview is a browser-local epoch. A Preview seal, if you ask for one, carries the digest in a signed statement. The chain does not verify ML-DSA; the desk keys do.
      </p>
      <MidnightProduct kind={kind} />
    </>
  );
}
