import { createFileRoute, Link } from "@tanstack/react-router";
import { ModelSelector } from "@/components/models/model-selector";
import { DEMOS, FEATURED, PRODUCTS } from "@/components/site/site-map";
import { networkName, useSeat } from "@/components/qvitrn/seat-bar";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Q-VITRN · Seal your files with post-quantum proof" },
      { name: "description", content: "Lock a file so only you can open it, or prove every byte on a public ledger with an ML-DSA-65 seal. Anyone can verify, even with this site offline. Live on Hedera testnet." },
    ],
  }),
  component: Home,
});

const steps = [
  {
    n: "1",
    title: "Pick your files",
    body: "Choose up to 4,096 files. Each one is fingerprinted right here in your browser. The files themselves never leave your computer.",
  },
  {
    n: "2",
    title: "Seal them",
    body: "One ML-DSA-65 signature covers every fingerprint, and the receipt lands on the public Hedera ledger with a timestamp nobody can quietly edit.",
  },
  {
    n: "3",
    title: "Anyone can check",
    body: "Hand over the seal number. Anyone pastes it into Verify, or runs one small script, and gets PASS or the exact rule that failed.",
  },
] as const;

const uses = [
  ["Schools and students", "Seal a project, a thesis draft or an exam paper the day you hand it in. Show later that not one word changed."],
  ["Archives and records", "Prove a collection is byte-for-byte what you received, with a check anyone can rerun from the public ledger."],
  ["Legal and evidence", "Pin a set of files to a moment in time and give the other side a receipt they check themselves."],
  ["AI teams", "Receipt which prompt, model and output you shipped. Put risky agent changes behind a human approval."],
] as const;

function Home() {
  const seat = useSeat();
  const network = networkName(seat.chain);
  const hedera = seat.chain === "hedera";
  const midnight = seat.chain === "midnight";
  const vault = PRODUCTS.find((p) => p.to === "/vault")!;
  const seal = PRODUCTS.find((p) => p.to === "/seal")!;
  const verify = PRODUCTS.find((p) => p.to === "/verify")!;
  const stepsNow = hedera
    ? steps
    : midnight
      ? [
          { n: "1", title: "Pick Person 1", body: "The orange bar is the chain. These words change with it. Person 1 is Midnight Preview. Not mainnet." },
          { n: "2", title: "Connect, or open a local tool", body: "Start connects Lace or 1AM on Preview. Seal and Vault cut an epoch in the browser. Action Guard is the policy desk. Recovery Lab is a rehearsal. They are not the same screen." },
          { n: "3", title: "Anchor only if you ask the wallet", body: "A Preview transfer is optional. A link appears only after the indexer lists that hash. The transfer does not verify ML-DSA. Faucet funds and DUST are created in the wallet, not by this site." },
        ]
      : [
          { n: "1", title: "Pick Person 2", body: "The orange bar is the chain. These words change with it. Person 2 is Starknet Sepolia. Not mainnet." },
          { n: "2", title: "Run one action", body: "Open Start, Vault, a demo, Action Guard, Recovery, or Swap and press Run. The desk moves 1 raw unit of the Sepolia QVUSD rail. That token is not Hedera 0.0.11345194." },
          { n: "3", title: "Check Voyager", body: "A link appears only after Sepolia lists the transaction. The post-quantum signature stays in this browser." },
        ];
  const trustNow = [
    [midnight ? "Two families" : "ML-DSA-65", midnight ? "ML-DSA-65 and SLH-DSA-SHA2-128s both have to verify" : "NIST FIPS 204 post-quantum signature stays in this browser"],
    ["Selected chain", hedera ? "Receipts on Hedera testnet, ordered and timestamped" : midnight ? "Anchor is a native tNIGHT transfer on Midnight Preview" : "Anchor is 1 raw unit on the Starknet Sepolia QVUSD rail"],
    ["What you can check", hedera ? "Check a seal from the public mirror, no account, no call to us" : "Open the receipt link. If the indexer has no hash, there is no receipt."],
    ["Not mainnet", hedera ? "Free test credit. Not money. Not yet audited" : "Preview or Sepolia only. Not money. Not yet audited"],
  ] as const;
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-14 px-4 py-10 sm:px-8" data-page="home">
      {/* Hero */}
      <section className="flex flex-col gap-5" data-testid="home-hero">
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase" data-testid="home-chain">
          {seat.name} · {network} · post-quantum file protection · not mainnet
        </p>
        <h1 className="max-w-3xl font-serif text-4xl leading-[1.05] sm:text-6xl">Prove your files are untouched. Let anyone check.</h1>
        <p className="max-w-2xl text-lg leading-relaxed text-foam sm:text-xl">
          Q-VITRN seals your files with a post-quantum signature in this browser.
          {hedera
            ? " Person 3 writes the receipt to Hedera testnet. Lock the file so only you can open it, or prove every byte so anyone can check it."
            : midnight
              ? " Person 1 signs in this browser with two families, ML-DSA-65 and SLH-DSA-SHA2-128s, wraps one epoch key, and binds the public objects with a one-time SHA-256 chain. Preview can list one native transfer of that digest."
              : " Person 2 anchors that action on Starknet Sepolia as 1 raw unit of a separate QVUSD rail. It is not the Hedera token."}
        </p>
        <div className="flex flex-wrap gap-3" data-testid="home-ctas">
          <Link to="/seal" className="rounded-md bg-[#e85d04] px-5 py-3 font-mono text-sm text-[#1a0d09] no-underline hover:bg-[#ff7a1a]">
            Seal a file
          </Link>
          <Link to="/verify" className="rounded-md border border-[#e85d04] px-5 py-3 font-mono text-sm text-[#ffb072] no-underline hover:bg-panel-2">
            Verify a seal (free)
          </Link>
          <Link to="/vault" className="rounded-md border border-line px-5 py-3 font-mono text-sm text-foam no-underline hover:bg-panel-2">
            Lock a file in the Vault
          </Link>
        </div>
        <p className="font-mono text-xs text-mist">
          New here?{" "}
          <Link to="/start" className="underline">
            {hedera ? "Get free test credit in one click" : `Run ${network} from Start`}
          </Link>{" "}
          · <Link to="/guide" className="underline">Steps for {seat.name}</Link>
        </p>
      </section>

      {/* Trust strip */}
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="home-trust">
        {trustNow.map(([title, body]) => (
          <div key={title} className="rounded-lg border border-line-dark bg-panel px-3 py-3">
            <p className="font-mono text-sm text-[#ffb072]">{title}</p>
            <p className="mt-1 text-xs leading-snug text-mist">{body}</p>
          </div>
        ))}
      </section>

      {/* Main attractions */}
      <section data-testid="home-featured">
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Main attractions · free · no wallet needed</p>
        <h2 className="mt-2 font-serif text-3xl sm:text-4xl">Two labs you can run right now.</h2>
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          {FEATURED.map((f) => (
            <article key={f.to} className="flex flex-col rounded-xl border border-[#9a3412] bg-panel p-5" data-featured-card={f.to}>
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-[11px] tracking-widest text-signal uppercase">{f.price}</p>
                <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[10px] text-mist">{f.badge}</span>
              </div>
              <h3 className="mt-1 font-serif text-3xl">{f.name}</h3>
              <p className="mt-2 text-lg leading-snug text-foam">{f.pitch}</p>
              <ul className="mt-3 flex flex-1 flex-col gap-1.5 text-sm leading-relaxed">
                {f.points.map((pt) => (
                  <li key={pt} className="flex gap-2">
                    <span aria-hidden className="text-copper">✓</span>
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Link to={f.to} className="rounded-md bg-[#e85d04] px-5 py-2.5 font-mono text-sm text-[#1a0d09] no-underline hover:bg-[#ff7a1a]">
                  Open {f.name}
                </Link>
                <Link to="/guide" hash={f.guide} className="font-mono text-xs text-mist">
                  Step-by-step guide
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Plain words */}
      <section className="grid gap-6 sm:grid-cols-[1fr_1.2fr] sm:items-start" data-testid="home-plain">
        <div>
          <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">In plain words</p>
          <h2 className="mt-2 font-serif text-3xl sm:text-4xl">A fingerprint for your file, signed and pinned in public.</h2>
        </div>
        <div className="flex flex-col gap-3 text-base leading-relaxed">
          <p>
            Every file has a fingerprint: a short code worked out from every single byte. Change one letter and the fingerprint is completely different.
          </p>
          <p>
            {midnight
              ? "Person 1 signs that fingerprint twice: ML-DSA-65 and SLH-DSA-SHA2-128s. A fresh ML-KEM-768 wrap covers one epoch key. A one-time SHA-256 chain binds the public objects, which is the relation Midnight can recompute. The optional Preview anchor is one native transfer of the digest. The cut itself is not that transfer, and it is not a claim that every future attack fails."
              : hedera
                ? "Q-VITRN signs that fingerprint with ML-DSA-65, a signature standard NIST published for the post-quantum era, and writes it to Hedera, a public ledger where each entry gets a fixed place and time."
                : "Q-VITRN signs that fingerprint with ML-DSA-65 in this browser. Person 2 anchors a digest on Starknet Sepolia. The signature stays here."}
          </p>
          <p>
            Later, anyone can work out the fingerprint again and compare. Same fingerprint, same file. Different, and the check says so. Want the file itself kept private too? The Vault encrypts it so only your key file opens it.
          </p>
        </div>
      </section>

      {/* How it works */}
      <section data-testid="home-steps">
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">How it works</p>
        <h2 className="mt-2 font-serif text-3xl sm:text-4xl">Three steps. Seconds, not days.</h2>
        <ol className="mt-5 grid gap-3 sm:grid-cols-3">
          {stepsNow.map((s) => (
            <li key={s.n} className="rounded-lg border border-line-dark bg-panel p-4">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-[#e85d04] font-mono text-sm text-[#1a0d09]">{s.n}</span>
              <p className="mt-3 font-serif text-2xl text-[#ffb072]">{s.title}</p>
              <p className="mt-2 text-sm leading-relaxed">{s.body}</p>
            </li>
          ))}
        </ol>
        <ul className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4" data-testid="home-proof">
          <li className="rounded-md border border-line-dark px-3 py-2"><strong className="font-serif text-xl text-foam">4,096 files</strong><br /><span className="text-mist">in one batch, 26.8 s</span></li>
          <li className="rounded-md border border-line-dark px-3 py-2"><strong className="font-serif text-xl text-foam">~4.3 s</strong><br /><span className="text-mist">seal to receipt, 5 files</span></li>
          <li className="rounded-md border border-line-dark px-3 py-2"><strong className="font-serif text-xl text-foam">0 calls to us</strong><br /><span className="text-mist">to verify a seal</span></li>
          <li className="rounded-md border border-line-dark px-3 py-2"><strong className="font-serif text-xl text-foam">Free</strong><br /><span className="text-mist">to verify and to use the Vault</span></li>
        </ul>
        <p className="mt-2 font-mono text-[11px] text-faint">Timings are from recorded testnet runs.</p>
      </section>

      {/* Main products */}
      <section data-testid="home-products">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Start with these</p>
            <h2 className="mt-2 font-serif text-3xl sm:text-4xl">Lock it. Seal it. Verify it.</h2>
          </div>
          <Link to="/products" className="font-mono text-sm">All {PRODUCTS.length} products →</Link>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {[
            { e: vault, cta: "Lock a file" },
            { e: seal, cta: "Seal files" },
            { e: verify, cta: "Verify a seal" },
          ].map(({ e, cta }) => (
            <article key={e.to} className="flex flex-col rounded-lg border border-line-dark bg-panel p-4">
              <p className="font-mono text-[11px] tracking-widest text-signal uppercase">{e.price}</p>
              <h3 className="mt-1 font-serif text-2xl">{e.name}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed">{e.line}</p>
              <div className="mt-4 flex items-center justify-between gap-2">
                <Link to={e.to} className="rounded-md bg-[#e85d04] px-4 py-2 font-mono text-xs text-[#1a0d09] no-underline">{cta}</Link>
                <Link to="/guide" hash={e.guide} className="font-mono text-xs text-mist">How to</Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Uses */}
      <section data-testid="home-audiences">
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Use it for</p>
        <h2 className="mt-2 font-serif text-3xl sm:text-4xl">Anything you may need to prove later.</h2>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {uses.map(([title, body]) => (
            <div key={title} className="rounded-lg border border-line-dark p-4">
              <p className="font-serif text-xl text-[#ffb072]">{title}</p>
              <p className="mt-1 text-sm leading-relaxed">{body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Model picker teaser */}
      <section className="rounded-xl border border-[#9a3412] bg-panel p-5" data-testid="home-models">
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Your proof, your choice</p>
        <h2 className="mt-2 font-serif text-3xl">Four seal models. Classic is the default.</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed">
          Classic puts one ML-DSA-65 seal on the public ledger. New signs with a category-5 pair, ML-DSA-87 and SLH-DSA-SHA2-256f. Both gives you one of each. Hybrid binds them into a single receipt that passes only when both halves pass. Your pick is saved in this browser and used on every page that supports it.
        </p>
        <ModelSelector where="home" />
        <Link to="/models" className="mt-3 inline-block font-mono text-sm">Compare the four models →</Link>
      </section>

      {/* Demos teaser */}
      <section data-testid="home-demos">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Try it yourself</p>
            <h2 className="mt-2 font-serif text-3xl sm:text-4xl">{DEMOS.length} live demos, one page.</h2>
          </div>
          <Link to="/demos" className="font-mono text-sm">Open all demos →</Link>
        </div>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-mist">
          {midnight
            ? "Each demo on Person 1 is an epoch over that demo's statement. Open one and press Cut epoch. The anchor is a separate Preview transfer, and only if the indexer lists it."
            : "Escrow that needs two post-quantum approvals, receipts folded into one root, fair draws, block-header attestations and more. Each demo works with a brand-new wallet: set up once for free, then press Run."}
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {DEMOS.filter((d) => ["/escrow", "/auction2"].includes(d.to)).map((d) => (
            <Link key={d.to} to={d.to} className="rounded-lg border border-line-dark bg-panel p-4 no-underline hover:border-[#e85d04]">
              <p className="font-mono text-[11px] tracking-widest text-mist uppercase">{midnight ? "Epoch" : d.price}</p>
              <p className="mt-1 font-serif text-2xl text-[#ffb072]">{d.name}</p>
              <p className="mt-1 text-sm text-foam">{midnight ? "Cut a dual-family epoch over this demo. No token on this seat." : d.line}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Closing CTA */}
      <section className="flex flex-col items-start gap-3 rounded-xl bg-[#e85d04] p-6 text-[#1a0d09]" data-testid="home-cta">
        <h2 className="font-serif text-3xl !text-[#1a0d09]">{hedera ? "Ready when you are. Setup is one click." : `${seat.name} is selected. Run on ${network}.`}</h2>
        <p className="max-w-xl text-sm">
          {hedera
            ? "Connect a wallet, press Set up, and the faucet sends free test HBAR and test credit. No install, no card."
            : midnight
              ? "Open Seal and press Cut epoch. Then Anchor. A Preview link appears only after the indexer lists the transfer."
              : "Do not use the Hedera faucet on this seat. Press Run. One press is one Starknet Sepolia transfer."}
        </p>
        <Link to="/start" className="rounded-md bg-[#1a0d09] px-5 py-3 font-mono text-sm text-[#ffd7b8] no-underline">{hedera ? "Start free" : "Open Start"}</Link>
        <p className="font-mono text-[11px]">
          {hedera
            ? "Hedera testnet · QVUSD is test credit, not money · no independent audit yet · the fee-paying Hedera key is still classical (ECDSA)."
            : `${network} · not mainnet · no independent audit yet · post-quantum signature stays in the browser.`}
        </p>
      </section>
    </main>
  );
}
