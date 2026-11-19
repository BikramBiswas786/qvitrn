import { Link } from "@tanstack/react-router";
import type { Entry } from "./site-map";

/** One service as a card: name, plain one-liner, price, Try button and a link to its walkthrough. */
export function HubCard({ item, cta = "Try it", price }: { item: Entry; cta?: string; price?: string }) {
  const shown = price ?? item.price;
  return (
    <article className="flex flex-col rounded-lg border border-line-dark bg-panel p-4" data-hub-card={item.to}>
      <div className="flex items-center justify-between gap-2">
        <p className={`font-mono text-[11px] tracking-widest uppercase ${shown === "Free" || shown.startsWith("Free") ? "text-signal" : "text-mist"}`}>{shown}</p>
        {item.badge && item.badge !== "Free" ? (
          <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[10px] text-mist">{item.badge}</span>
        ) : null}
      </div>
      <h3 className="mt-1 font-serif text-2xl">{item.name}</h3>
      <p className="mt-1 flex-1 text-sm leading-relaxed">{item.line}</p>
      <div className="mt-4 flex items-center justify-between gap-2">
        <Link to={item.to} className="rounded-md bg-[#e85d04] px-4 py-2 font-mono text-xs text-[#1a0d09] no-underline hover:bg-[#ff7a1a]">
          {cta}
        </Link>
        <Link to="/guide" hash={item.guide} className="font-mono text-xs text-mist">
          Step-by-step guide
        </Link>
      </div>
    </article>
  );
}
