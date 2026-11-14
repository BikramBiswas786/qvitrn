import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export const Route = createFileRoute("/guide")({ component: GuidePage });

/** Rewrite relative screenshot paths so they hit public/guide/screenshots on the live site. */
function rewriteImgSrc(src?: string): string | undefined {
  if (!src) return src;
  if (src.startsWith("screenshots/")) return `/guide/${src}`;
  if (src.startsWith("./screenshots/")) return `/guide/${src.slice(2)}`;
  return src;
}

function GuidePage() {
  const [md, setMd] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/guide/USER-GUIDE.md")
      .then(async (res) => {
        if (!res.ok) throw new Error(`Could not load guide (${res.status}).`);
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
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-8">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">User guide</p>
      <h1 className="mt-2 font-serif text-4xl">From first click to verified proof: the complete guide</h1>
      <p className="mt-3 text-base leading-7">
        Every page, every button, with screenshots from real testnet runs. Start with <Link to="/start" className="underline">Start</Link>, seal a batch on <Link to="/seal" className="underline">Seal</Link>, then prove it yourself on <Link to="/verify" className="underline">Verify</Link>.
      </p>
      <p className="mt-3 text-sm leading-6 text-muted">
        Live copy of <code>docs/qvitrn/USER-GUIDE.md</code> with screenshots from{" "}
        <code>/guide/screenshots/</code>. Also in the repo under <code>docs/qvitrn/</code>.{" "}
        <Link to="/" className="underline">
          Back to the desk
        </Link>
        .
      </p>

      {error ? <p className="mt-6 text-sm text-red-800">{error}</p> : null}
      {!error && !md ? <p className="mt-6 font-mono text-xs text-muted">Loading guide…</p> : null}

      {md ? (
        <article className="guide-md mt-8 space-y-4 text-sm leading-6">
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
                <a href={href} className="underline" target={href?.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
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
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">{children}</table>
                </div>
              ),
              th: ({ children }) => <th className="border-b border-line px-2 py-1 font-mono">{children}</th>,
              td: ({ children }) => <td className="border-b border-line/60 px-2 py-1 align-top">{children}</td>,
              hr: () => <hr className="border-line" />,
              em: ({ children }) => <em className="italic">{children}</em>,
              blockquote: ({ children }) => (
                <blockquote className="border-l-2 border-line pl-3 text-xs leading-5 text-muted">{children}</blockquote>
              ),
              img: ({ src, alt }) => (
                <figure className="my-4 overflow-hidden rounded border border-line bg-paper">
                  <img
                    src={rewriteImgSrc(typeof src === "string" ? src : undefined)}
                    alt={alt ?? ""}
                    className="h-auto w-full"
                    loading="lazy"
                  />
                  {alt ? <figcaption className="px-3 py-2 font-mono text-[11px] text-muted">{alt}</figcaption> : null}
                </figure>
              ),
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
