import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export const Route = createFileRoute("/compare")({ component: ComparePage });

function ComparePage() {
  const [md, setMd] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/compare/COMPARISON.md")
      .then(async (res) => {
        if (!res.ok) throw new Error(`Could not load comparison (${res.status}).`);
        return res.text();
      })
      .then((text) => {
        if (!cancelled) setMd(text);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-8">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">Comparison</p>
      <h1 className="mt-2 font-serif text-4xl">Property by property: what you actually get</h1>
      <p className="mt-3 text-sm leading-6 text-muted">
        Line up the properties that matter (post-quantum seals, operator-free checks, privacy, recovery) against typical
        approaches, and judge for yourself. Q-VITRN runs on Hedera testnet with NIST post-quantum signatures (ML-DSA-65); it is
        software, not quantum hardware.{" "}
        <Link to="/guide" className="underline">
          User guide
        </Link>{" "}
        ·{" "}
        <Link to="/" className="underline">
          Desk
        </Link>
        .
      </p>
      {error ? <p className="mt-6 text-sm text-red-800">{error}</p> : null}
      {!error && !md ? <p className="mt-6 font-mono text-xs text-muted">Loading comparison…</p> : null}
      {md ? (
        <article className="mt-8 space-y-4 text-sm leading-6">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              h1: ({ children }) => <h2 className="font-serif text-3xl">{children}</h2>,
              h2: ({ children }) => (
                <h2 className="mt-10 border-t border-line pt-6 font-serif text-2xl">{children}</h2>
              ),
              h3: ({ children }) => <h3 className="mt-4 font-serif text-xl">{children}</h3>,
              p: ({ children }) => <p className="text-sm leading-6">{children}</p>,
              ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
              ol: ({ children }) => <ol className="list-decimal space-y-1 pl-5">{children}</ol>,
              li: ({ children }) => <li className="leading-6">{children}</li>,
              a: ({ href, children }) => (
                <a
                  href={href}
                  className="underline break-all"
                  target={href?.startsWith("http") ? "_blank" : undefined}
                  rel="noreferrer"
                >
                  {children}
                </a>
              ),
              code: ({ children }) => (
                <code className="rounded bg-ink/5 px-1 font-mono text-[0.85em]">{children}</code>
              ),
              pre: ({ children }) => (
                <pre className="overflow-x-auto rounded bg-ink/5 p-3 font-mono text-xs">{children}</pre>
              ),
              table: ({ children }) => (
                <div className="my-4 overflow-x-auto">
                  <table className="w-full min-w-[48rem] border-collapse text-left text-[11px] leading-4">{children}</table>
                </div>
              ),
              th: ({ children }) => (
                <th className="border border-line bg-ink/5 px-2 py-1 align-top font-mono font-semibold">{children}</th>
              ),
              td: ({ children }) => <td className="border border-line/70 px-2 py-1 align-top">{children}</td>,
              hr: () => <hr className="border-line" />,
              strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
            }}
          >
            {md}
          </ReactMarkdown>
        </article>
      ) : null}
    </main>
  );
}
