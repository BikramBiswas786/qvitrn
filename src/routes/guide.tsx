import { createFileRoute, Link } from "@tanstack/react-router";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Children, isValidElement, type ReactNode } from "react";
import guideMd from "../../public/guide/USER-GUIDE.md?raw";
import midnightMd from "../../public/guide/MIDNIGHT.md?raw";
import { ALL_SERVICES, DEMOS, FEATURED, PRODUCTS, START } from "@/components/site/site-map";
import { MidnightWallet } from "@/components/qvitrn/midnight-wallet";
import { networkName, useSeat } from "@/components/qvitrn/seat-bar";

export const Route = createFileRoute("/guide")({
  head: () => ({ meta: [{ title: "Guide · where to do what · Q-VITRN" }] }),
  component: GuidePage,
});

/** Rewrite relative screenshot paths so they hit public/guide/screenshots on the live site. */
function rewriteImgSrc(src?: string): string | undefined {
  if (!src) return src;
  if (src.startsWith("screenshots/")) return `/guide/${src}`;
  if (src.startsWith("./screenshots/")) return `/guide/${src.slice(2)}`;
  return src;
}

const ANCHORS = new Map<string, string>(ALL_SERVICES.map((e) => [e.name, e.guide]));

function textOf(node: ReactNode): string {
  let out = "";
  Children.forEach(node, (child) => {
    if (typeof child === "string" || typeof child === "number") out += String(child);
    else if (isValidElement<{ children?: ReactNode }>(child)) out += textOf(child.props.children);
  });
  return out;
}

function slug(text: string): string {
  return ANCHORS.get(text) ?? text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

const TASKS: { want: string; to: string; where: string; guide: string }[] = [
  { want: "Get free test credit and a wallet", to: "/start", where: "Get started → Free setup", guide: "start" },
  { want: "Keep a file private so only I can open it", to: "/vault", where: "Products → Vault", guide: "vault" },
  { want: "Prove my files never changed", to: "/seal", where: "Products → Seal files", guide: "seal" },
  { want: "Check a seal someone gave me", to: "/verify", where: "Products → Verify a seal", guide: "verify" },
  { want: "Stamp a short text, like a clause or an idea", to: "/stamp", where: "Products → Stamp a text", guide: "stamp" },
  { want: "Check whether a text was stamped", to: "/check", where: "Products → Check a text", guide: "check" },
  { want: "Record which prompt, model and output I produced", to: "/job", where: "Products → AI job receipt", guide: "job" },
  { want: "Choose a stronger or double proof", to: "/models", where: "Products → Seal models", guide: "models" },
  { want: "Put an AI agent's code changes behind a human", to: "/action-guard", where: "Action Guard (main menu)", guide: "action-guard" },
  { want: "Rehearse recovering a lost key", to: "/recovery", where: "Recovery Lab (main menu)", guide: "recovery" },
  { want: "Release a payment only with 2 approvals", to: "/escrow", where: "Demos → Escrow", guide: "escrow" },
  { want: "Top up credit with testnet HBAR", to: "/swap", where: "Get started → Get QVUSD", guide: "swap" },
  { want: "Call it from my own code", to: "/build", where: "Products → Developer API", guide: "build" },
  { want: "Try every service in one go", to: "/start", where: "Free setup → Run all 24", guide: "start" },
];

const MIDNIGHT_TASKS: { want: string; to: string; where: string }[] = [
  { want: "Connect Lace or 1AM and see my Preview address", to: "/start", where: "Start here" },
  { want: "Get test tNIGHT and DUST", to: "/start", where: "Start · faucet link, then Generate DUST in the wallet" },
  { want: "Seal a file in the browser", to: "/seal", where: "Products → Seal files" },
  { want: "Check an epoch file", to: "/verify", where: "Products → Verify" },
  { want: "Run the synthetic Action Guard walkthrough", to: "/action-guard", where: "Action Guard · mock provider" },
  { want: "Open a repository desk and connect GitHub", to: "/action-guard", where: "Action Guard · create desk, then Connect GitHub" },
  { want: "Rehearse recovery without touching a wallet seed", to: "/recovery", where: "Recovery Lab" },
  { want: "Read what the bridge does not do", to: "/bridge", where: "Post-quantum bridge · not atomic" },
];

const STARK_TASKS: { want: string; to: string; where: string }[] = [
  { want: "Run one Sepolia desk action", to: "/start", where: "Start here · no browser Starknet wallet required" },
  { want: "See that the three rails are not one asset", to: "/rails", where: "Chain rails" },
  { want: "Understand the non-atomic bridge", to: "/bridge", where: "Post-quantum bridge" },
  { want: "Run Action Guard without GitHub", to: "/action-guard", where: "Synthetic demo" },
  { want: "Rehearse recovery locally", to: "/recovery", where: "Recovery Lab" },
];

function GuidePage() {
  const seat = useSeat();
  const network = networkName(seat.chain);
  const hedera = seat.chain === "hedera";
  const midnight = seat.chain === "midnight";
  const steps = hedera
    ? [
        ["1. Free setup", "Open Start. Connect a wallet. Press Set up. PQFaucet pays this wallet once: test HBAR, wallet QVUSD, and service credit."],
        ["2. Products", "Vault locks a file in the browser. Seal writes a Hedera topic receipt. Verify reads the mirror. Stamp, Check, and the job receipt use the same credit."],
        ["3. Demos, Action Guard, Recovery", "Open each demo and press Run. Action Guard and Recovery Lab also run locally in the browser. Person 3 can anchor them on topic 0.0.11345042."],
        ["4. Swap", "If the faucet will not pay this address again, swap 1 testnet HBAR for 50 QVUSD. The whole transaction reverts if the contract cannot pay."],
      ]
    : midnight
      ? [
          ["1. Read the Midnight manual", "The local proof server steps are at the top of the manual below. Cell 6847a6bf312f1eb46d07f0bc8277b3426949390170b0efa2d2bc1913fa9a0e17 is a legacy build, source match unproven."],
          ["2. What the cell stores", "The legacy cell stores one sentence digest, 6703ccf7091af2fe3a09b8b7e27811ba14edc8b17e930571f685e7654fe66a2b. A developer commit is different: the epoch statement, domain qvitrn/midnight-epoch@1 plus the length-prefixed message, keys, signatures, and KEM objects. commit(digest) would store those 32 bytes. The wallet only authorizes a tNIGHT transfer. The ledger lists the transfer, not the statement."],
          ["3. Verify", "Open Verify and paste that JSON. Both families and the hash chain are checked here. No wallet."],
          ["4. Connect, fund, register DUST, test", "Generate a desk wallet or connect Lace/1AM. Fund at the Preview faucet. Generate tDUST. Then run any anchor. The commitment stores only a 32-byte SHA-256 of one sentence. Sources and compile record are public."],
        ]
      : [
          ["1. This seat", "The bar says Starknet Sepolia. Nothing here is mainnet."],
          ["2. Run", "Open Start and press Run. The desk account submits. A browser wallet is not required."],
          ["3. Receipt", "Success is a Voyager link after Sepolia lists the transaction. The post-quantum signature stays in this browser."],
          ["4. Limit", "This seat does not pay a faucet and does not ask you to install an extension."],
        ];
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-8" data-page="guide">
      <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase" data-testid="guide-chain">{seat.name} · {network}</p>
      <h1 className="mt-2 font-serif text-4xl sm:text-5xl">
        {hedera ? "Where to do what, and exactly how." : `Steps for ${seat.name} on ${network}.`}
      </h1>
      <p className="mt-3 max-w-2xl text-lg leading-relaxed">
        {hedera
          ? "Person 3 is selected. The walkthrough below is the Hedera testnet manual: faucet, QVUSD credit, topic receipts, and mirror checks."
          : midnight
            ? "These steps are the epoch desk: two signature families, one wrap, one hash chain. The cut runs in this browser."
            : "Person 2 is selected. The steps below are the Starknet Sepolia desk. The post-quantum signature stays in the browser."}
      </p>
      {midnight ? <div className="mt-6"><MidnightWallet /></div> : null}
      <ol className="mt-6 flex flex-col gap-3" data-testid="guide-steps">
        {steps.map(([title, body]) => (
          <li key={title} className="rounded-lg border border-line-dark px-3 py-3">
            <p className="font-serif text-xl">{title}</p>
            <p className="mt-1 text-sm leading-6">{body}</p>
          </li>
        ))}
      </ol>

      <section className="mt-8" data-testid="task-map">
        <h2 className="font-serif text-3xl">I want to…</h2>
        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {(midnight ? MIDNIGHT_TASKS : hedera ? TASKS : STARK_TASKS).map((t) => (
            <li key={t.want + t.to} className="flex flex-col rounded-lg border border-line-dark bg-panel px-3 py-3">
              <span className="text-base">{t.want}</span>
              <span className="mt-1 font-mono text-xs text-mist">{t.where}</span>
              <span className="mt-2 flex gap-4 font-mono text-xs">
                <Link to={t.to}>Open</Link>
                {"guide" in t && t.guide ? <a href={`#${t.guide}`}>Steps ↓</a> : null}
              </span>
            </li>
          ))}
        </ul>
      </section>
      {hedera ? (
      <nav className="mt-8 rounded-lg border border-line-dark px-4 py-3" aria-label="All walkthroughs" data-testid="guide-index">
        <p className="font-mono text-[10px] tracking-[0.18em] text-faint uppercase">All walkthroughs</p>
        {[
          ["Get started", START],
          ["Products", PRODUCTS],
          ["Featured", FEATURED],
          ["Demos", DEMOS],
        ].map(([label, list]) => (
          <p key={label as string} className="mt-2 text-sm leading-7">
            <strong className="mr-2 font-mono text-xs text-copper">{label as string}</strong>
            {(list as typeof PRODUCTS).map((e, i) => (
              <span key={e.to}>
                {i ? " · " : ""}
                <a href={`#${e.guide}`}>{e.name}</a>
              </span>
            ))}
          </p>
        ))}
      </nav>
      ) : null}
      {hedera ? (
        <>
      <p className="mt-4 text-sm leading-6" data-testid="guide-other-chain">
        The manual below is the Hedera testnet walkthrough: faucet, QVUSD test credit, topic receipts, and mirror checks.
      </p>

      <article className="guide-md mt-8 space-y-4 text-sm leading-6">

        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            h1: () => null,
            h2: ({ children }) => (
              <h2 id={slug(textOf(children))} className="mt-12 scroll-mt-20 border-t border-line pt-6 font-serif text-3xl">
                {children}
              </h2>
            ),
            h3: ({ children }) => (
              <h3 id={slug(textOf(children))} className="mt-10 scroll-mt-20 font-serif text-2xl">
                {children}
              </h3>
            ),
            // A div, not a p: an image renders a figure, which may not sit inside a p (hydration).
            p: ({ children }) => <div className="text-base leading-7">{children}</div>,
            ul: ({ children }) => <ul className="list-disc space-y-1 pl-5 text-base">{children}</ul>,
            ol: ({ children }) => <ol className="list-decimal space-y-1.5 pl-5 text-base">{children}</ol>,
            li: ({ children }) => <li className="leading-7">{children}</li>,
            a: ({ href, children }) => (
              <a href={href} className="underline" target={href?.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
                {children}
              </a>
            ),
            code: ({ children }) => <code className="rounded bg-panel-2 px-1 font-mono text-[0.85em]">{children}</code>,
            pre: ({ children }) => <pre className="overflow-x-auto rounded-lg bg-panel p-3 font-mono text-xs">{children}</pre>,
            table: ({ children }) => (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">{children}</table>
              </div>
            ),
            th: ({ children }) => <th className="border-b border-line px-2 py-1 font-mono">{children}</th>,
            td: ({ children }) => <td className="border-b border-line/60 px-2 py-1 align-top">{children}</td>,
            hr: () => <hr className="border-line" />,
            blockquote: ({ children }) => <blockquote className="rounded-lg border-l-4 border-[#e85d04] bg-panel px-4 py-2 text-sm">{children}</blockquote>,
            img: ({ src, alt }) => (
              <figure className="my-4 overflow-hidden rounded-lg border border-line-dark bg-panel">
                <img src={rewriteImgSrc(typeof src === "string" ? src : undefined)} alt={alt ?? ""} className="h-auto w-full" loading="lazy" />
                {alt ? <figcaption className="px-3 py-2 font-mono text-[11px] text-muted">{alt}</figcaption> : null}
              </figure>
            ),
            strong: ({ children }) => <strong className="font-semibold text-[#ffb072]">{children}</strong>,
          }}
        >
          {guideMd}
        </ReactMarkdown>
      </article>
      <p className="mt-10 text-sm text-mist">
        Also in the repository as <code>docs/qvitrn/USER-GUIDE.md</code>. Missing something? Every product page also has a link back here.
      </p>
        </>
      ) : midnight ? (
        <article className="guide-md mt-8 space-y-4 text-sm leading-6" data-testid="midnight-guide">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              h1: ({ children }) => <h1 className="mt-8 font-serif text-4xl">{children}</h1>,
              h2: ({ children }) => (
                <h2 id={slug(textOf(children))} className="mt-12 scroll-mt-20 border-t border-line pt-6 font-serif text-3xl">
                  {children}
                </h2>
              ),
              h3: ({ children }) => (
                <h3 id={slug(textOf(children))} className="mt-10 scroll-mt-20 font-serif text-2xl">
                  {children}
                </h3>
              ),
              p: ({ children }) => <div className="text-base leading-7">{children}</div>,
              ul: ({ children }) => <ul className="list-disc space-y-1 pl-5 text-base">{children}</ul>,
              ol: ({ children }) => <ol className="list-decimal space-y-1.5 pl-5 text-base">{children}</ol>,
              li: ({ children }) => <li className="leading-7">{children}</li>,
              a: ({ href, children }) => (
                <a href={href} className="underline" target={href?.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
                  {children}
                </a>
              ),
              code: ({ children }) => <code className="rounded bg-panel-2 px-1 font-mono text-[0.85em]">{children}</code>,
              pre: ({ children }) => <pre className="overflow-x-auto rounded-lg bg-panel p-3 font-mono text-xs">{children}</pre>,
              table: ({ children }) => (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">{children}</table>
                </div>
              ),
              th: ({ children }) => <th className="border-b border-line px-2 py-1 font-mono">{children}</th>,
              td: ({ children }) => <td className="border-b border-line/60 px-2 py-1 align-top">{children}</td>,
              hr: () => <hr className="border-line" />,
              blockquote: ({ children }) => <blockquote className="rounded-lg border-l-4 border-[#e85d04] bg-panel px-4 py-2 text-sm">{children}</blockquote>,
              strong: ({ children }) => <strong className="font-semibold text-[#ffb072]">{children}</strong>,
            }}
          >
            {midnightMd}
          </ReactMarkdown>
        </article>
      ) : (
        <p className="mt-8 text-sm" data-testid="guide-other-chain">The steps above are the whole manual for this seat.</p>
      )}
    </main>
  );
}
