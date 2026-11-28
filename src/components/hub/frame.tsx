import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

/** The hub header: a way back to the hub, and Verify always in reach. */
export function HubHeader() {
  return (
    <nav className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs" aria-label="Hub">
      <Link to="/hub" className="text-foam underline">
        Q-VITRN preview
      </Link>
      <Link to="/hub/evidence" className="min-h-11 content-center rounded-md border border-[#e85d04] px-3 text-foam no-underline" aria-label="Verify a receipt">
        Verify
      </Link>
    </nav>
  );
}

export function DeskFrame({
  kicker,
  title,
  lede,
  children,
}: {
  kicker: string;
  title: string;
  lede: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8" data-page={kicker}>
      <HubHeader />
      <header>
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">{kicker}</p>
        <h1 className="mt-2 font-serif text-4xl">{title}</h1>
        <p className="mt-3 text-lg leading-relaxed">{lede}</p>
      </header>
      {children}
    </main>
  );
}

export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
