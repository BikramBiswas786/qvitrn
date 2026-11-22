import { Link } from "@tanstack/react-router";
import { MIDNIGHT_DEMOS } from "../pages-list";
import { PreviewLimits } from "../binding";

const STEPS = [
  { n: "1", title: "Cut it in this browser", body: "Open Start and press Run, or open Seal and press Cut epoch. You get a public seal signed by two NIST families. No extension is required." },
  { n: "2", title: "Hand over the file", body: "The receipt is the JSON you download. Anyone can paste it into Verify and recheck ML-DSA-65, SLH-DSA-SHA2-128s and the hash chain, with no wallet." },
  { n: "3", title: "A transfer is optional", body: "A Preview self-transfer spends tNIGHT and returns an explorer link. It does not carry the digest and it does not verify the signatures. Faucet funds and DUST are created in the wallet, not by this site." },
] as const;

const TRUST = [
  ["Two families", "ML-DSA-65 and SLH-DSA-SHA2-128s both have to verify"],
  ["Cut locally", "The epoch is cut in this browser. Secrets stay in the tab."],
  ["What you can check", "The downloaded JSON. If the indexer has no hash, there is no transfer."],
  ["Not mainnet", "Midnight Preview only. Not money. Not yet audited"],
] as const;

export function MidnightHomePage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-14 px-4 py-10 sm:px-8" data-page="home">
      <section className="flex flex-col gap-5" data-testid="home-hero">
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase" data-testid="home-chain">
          Person 1 · Midnight Preview · not mainnet
        </p>
        <h1 className="max-w-3xl font-serif text-4xl leading-[1.05] sm:text-6xl">The browser checks the receipt. Compact checks the binding.</h1>
        <PreviewLimits />
        <ol className="grid gap-2 text-sm sm:grid-cols-3" data-testid="home-layers">
          <li className="border border-line px-3 py-2"><strong>Browser.</strong> Generates the receipt and verifies ML-DSA-65 and SLH-DSA-SHA2-128s.</li>
          <li className="border border-line px-3 py-2"><strong>Compact.</strong> Recomputes the binding of the file hash and the statement. It does not verify those signatures.</li>
          <li className="border border-line px-3 py-2"><strong>Public record.</strong> Receipt, hashes, contract, transaction, and block. Midnight Preview only.</li>
        </ol>
        <p className="max-w-2xl text-lg leading-relaxed text-foam sm:text-xl">
          Person 1 signs your file's fingerprint in this browser with ML-DSA-65 and SLH-DSA-SHA2-128s, wraps a one-epoch key with ML-KEM-768, and binds it all with a one-time SHA-256 chain. A forger has to break two different assumptions.
        </p>
        <section className="max-w-2xl border border-line p-3 text-sm" data-testid="launch-limits">
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Still open before a broader launch</p>
          <ul className="mt-2 list-disc pl-5">
            <li>A wallet transfer still needs Lace or 1AM on desktop Chrome or Edge. This site cannot install it, and it will not take a seed. Check the explorer yourself after Anchor. A browser cut that says verified is finished. It is not a pending transaction.</li>
            <li>Private GitHub analyze needs the App installed in this browser. Another login does not count. A throwaway public repository can be read without that install.</li>
            <li>The proof server is your localhost only. A remote URL is refused, so witnesses are not sent to a host this page does not control.</li>
            <li>No independent security review is published. This is a Preview demo, not audited infrastructure, and it does not stop a merge by itself.</li>
          </ul>
        </section>
        <div className="flex flex-wrap gap-3" data-testid="home-ctas">
          <Link to="/midnight/seal" className="rounded-md bg-[#e85d04] px-5 py-3 font-mono text-sm text-[#1a0d09] no-underline hover:bg-[#ff7a1a]">Cut a seal</Link>
          <Link to="/midnight/verify" className="rounded-md border border-[#e85d04] px-5 py-3 font-mono text-sm text-[#ffb072] no-underline hover:bg-panel-2">Verify an epoch (free)</Link>
          <Link to="/midnight/membership" className="rounded-md border border-line px-5 py-3 font-mono text-sm text-foam no-underline hover:bg-panel-2">Allowlist desk</Link>
        </div>
        <p className="font-mono text-xs text-mist">
          New here? <Link to="/midnight/start" className="underline">Run Midnight Preview from Start</Link> · <Link to="/midnight/guide" className="underline">Steps for Person 1</Link>
        </p>
      </section>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="home-trust">
        {TRUST.map(([title, body]) => (
          <div key={title} className="rounded-lg border border-line-dark bg-panel px-3 py-3">
            <p className="font-mono text-sm text-[#ffb072]">{title}</p>
            <p className="mt-1 text-xs leading-snug text-mist">{body}</p>
          </div>
        ))}
      </section>

      <section data-testid="home-featured">
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Main attractions · free · no wallet needed</p>
        <h2 className="mt-2 font-serif text-3xl sm:text-4xl">Two labs you can run right now.</h2>
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <article className="flex flex-col rounded-xl border border-[#9a3412] bg-panel p-5" data-featured-card="/midnight/action-guard">
            <h3 className="font-serif text-3xl">Action Guard</h3>
            <p className="mt-2 text-lg leading-snug text-foam">A demo desk. A secret path is refused and a changed byte is a new digest. It does not enforce a GitHub merge.</p>
            <Link to="/midnight/action-guard" className="mt-4 w-fit rounded-md bg-[#e85d04] px-5 py-2.5 font-mono text-sm text-[#1a0d09] no-underline">Open Action Guard</Link>
          </article>
          <article className="flex flex-col rounded-xl border border-[#9a3412] bg-panel p-5" data-featured-card="/midnight/recovery">
            <h3 className="font-serif text-3xl">Recovery Lab</h3>
            <p className="mt-2 text-lg leading-snug text-foam">Lose a key, not your records. Rehearse a guardian recovery end to end in this browser. It does not recover a wallet phrase.</p>
            <Link to="/midnight/recovery" className="mt-4 w-fit rounded-md bg-[#e85d04] px-5 py-2.5 font-mono text-sm text-[#1a0d09] no-underline">Open Recovery Lab</Link>
          </article>
        </div>
      </section>

      <section data-testid="home-steps">
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">How it works</p>
        <h2 className="mt-2 font-serif text-3xl sm:text-4xl">Three steps. No wallet for the first two.</h2>
        <ol className="mt-5 grid gap-3 sm:grid-cols-3">
          {STEPS.map((s) => (
            <li key={s.n} className="rounded-lg border border-line-dark bg-panel p-4">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-[#e85d04] font-mono text-sm text-[#1a0d09]">{s.n}</span>
              <p className="mt-3 font-serif text-2xl text-[#ffb072]">{s.title}</p>
              <p className="mt-2 text-sm leading-relaxed">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section data-testid="home-demos">
        <h2 className="font-serif text-3xl sm:text-4xl">{MIDNIGHT_DEMOS.length} demos, each its own epoch.</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-mist">Each demo on Person 1 is an epoch over that demo's statement. Open one and press Cut epoch. No token moves on this seat.</p>
        <Link to="/midnight/demos" className="mt-3 inline-block font-mono text-sm">Open all demos →</Link>
      </section>
    </main>
  );
}
