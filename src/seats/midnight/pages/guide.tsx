import { Link } from "@tanstack/react-router";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Children, isValidElement, type ReactNode } from "react";
import midnightMd from "../../../../public/guide/MIDNIGHT.md?raw";
import { MidnightWallet } from "../wallet";


/** Rewrite relative screenshot paths so they hit public/guide/screenshots on the live site. */
function rewriteImgSrc(src?: string): string | undefined {
  if (!src) return src;
  if (src.startsWith("screenshots/")) return `/guide/${src}`;
  if (src.startsWith("./screenshots/")) return `/guide/${src.slice(2)}`;
  return src;
}


function textOf(node: ReactNode): string {
  let out = "";
  Children.forEach(node, (child) => {
    if (typeof child === "string" || typeof child === "number") out += String(child);
    else if (isValidElement<{ children?: ReactNode }>(child)) out += textOf(child.props.children);
  });
  return out;
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}


const MIDNIGHT_TASKS: { want: string; to: string; where: string }[] = [
  { want: "Seal a dataset and keep the opening key", to: "/midnight/dataset-guide", where: "How to use · wallet to sealed file" },
  { want: "Get test tNIGHT and DUST", to: "/midnight/start", where: "Start · faucet link, then Generate DUST in the wallet" },
  { want: "Seal a file in the browser", to: "/midnight/seal", where: "Products → Seal files" },
  { want: "Check an epoch file", to: "/midnight/verify", where: "Products → Verify" },
  { want: "Run the synthetic Action Guard walkthrough", to: "/midnight/action-guard", where: "Action Guard · mock provider" },
  { want: "Open a repository desk and connect GitHub", to: "/action-guard/desk/midnight", where: "Private desk. Passphrase is not a GitHub password." },
  { want: "Rehearse recovery without touching a wallet seed", to: "/midnight/recovery", where: "Recovery Lab" },
  { want: "Enroll an allowlist and prove once", to: "/midnight/membership", where: "Membership" },
];


export function MidnightGuidePage() {
  const network = "Midnight Preview";
  const steps = [
          ["1. Read the Midnight manual", "Local proof server steps are at the top. The five separations are the pattern you can use today. Cell 6847a6bf312f1eb46d07f0bc8277b3426949390170b0efa2d2bc1913fa9a0e17 is a legacy build, source match unproven."],
          ["2. Name the object", "A browser receipt, a statement field, a file-hash commitment, a tNIGHT transfer, and an Ed25519 circuit check are different objects. The file-hash cell 5a43a086… stores a55dc93c…8d31. The older cell still stores the sentence. Compact checks Ed25519. It does not check ML-DSA or SLH-DSA, and it does not authorize the transaction."],
          ["3. Verify", "Open Verify and paste that JSON. Both families and the hash chain are checked here. No wallet."],
          ["4. Your wallet, only for a transfer", "Install Lace or 1AM on desktop Chrome or Edge and switch it to Midnight Preview. This page has no seed box. Fund at the Preview faucet. Generate tDUST in the wallet. The operator wallet is not used. A transfer does not prove the signatures."],
        ];
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-8" data-page="guide">
      <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase" data-testid="guide-chain">Person 1 · {network}</p>
      <h1 className="mt-2 font-serif text-4xl sm:text-5xl">
        {`Steps for Person 1 on ${network}.`}
      </h1>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed">
        Sealing a file and selling it is a different path. <Link className="underline" to="/midnight/dataset-guide">Start with the wallet and follow it to the sealed file</Link>.
      </p>
      <p className="mt-3 max-w-2xl text-lg leading-relaxed">
        {"These steps are the epoch desk: two signature families, one wrap, one hash chain. The cut runs in this browser."}
      </p>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed">
        <a className="underline" href="/papers/midnight-product-manual-84.pdf">Download the 84-page product manual (PDF)</a>
        . Reopen this link if an older copy is still on the phone. Pasting on Verify does not write a transaction. Private desk and Recovery print their receipts in the same form as the other products. Each product is one chapter, from the first click to that product's own Midnight transaction: Seal, Vault, Action Guard, the private desk, Recovery Lab, Escrow, and each of the 27 demos.
      </p>
      {<div className="mt-6"><MidnightWallet /></div>}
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
          {MIDNIGHT_TASKS.map((t) => (
            <li key={t.want + t.to} className="flex flex-col rounded-lg border border-line-dark bg-panel px-3 py-3">
              <span className="text-base">{t.want}</span>
              <span className="mt-1 font-mono text-xs text-mist">{t.where}</span>
              <span className="mt-2 flex gap-4 font-mono text-xs">
                <Link to={t.to}>Open</Link>
                              </span>
            </li>
          ))}
        </ul>
      </section>
            {(<article className="guide-md mt-8 space-y-4 text-sm leading-6" data-testid="midnight-guide">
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
        </article>)}
    </main>
  );
}
