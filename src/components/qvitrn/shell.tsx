import { Link } from "@tanstack/react-router";
import { useState } from "react";

const papers = [
  { to: "/guide", label: "Guide", note: "User guide with screenshots" },
  { to: "/compare", label: "Compare", note: "Q-VITRN vs other PQ chains" },
  { to: "/papers", label: "Papers", note: "Guidebook and whitepaper only" },
  { href: "/papers/guidebook.pdf", label: "Guidebook", note: "Full how-to for every page" },
  { href: "/papers/whitepaper.pdf", label: "Whitepaper", note: "Long scientific explanation" },
  { href: "/papers/ledger.xlsx", label: "Ledger", note: "The topic, copied into a sheet" },
] as const;

const desk = [
  { to: "/", label: "Desk" },
  { to: "/start", label: "Start" },
  { to: "/stamp", label: "Stamp" },
  { to: "/batch", label: "Batch" },
  { to: "/rollup", label: "Rollup" },
  { to: "/job", label: "Job" },
  { to: "/relay", label: "Relay" },
  { to: "/escrow", label: "Escrow" },
  { to: "/tescrow", label: "Tescrow" },
  { to: "/tthreshold", label: "T-threshold" },
  { to: "/ladder", label: "Ladder" },
  { to: "/custody", label: "Custody" },
  { to: "/migrate", label: "Migrate" },
  { to: "/guard", label: "Guard" },
  { to: "/jobbatch", label: "Job batch" },
  { to: "/attest", label: "Attest" },
  { to: "/auction2", label: "Auction2" },
  { to: "/bridge-fraud", label: "Bridge fraud" },
  { to: "/royalty-gate", label: "Royalty gate" },
  { to: "/segwit", label: "Witness" },
  { to: "/cage", label: "Cage" },
  { to: "/stages", label: "Stages" },
  { to: "/fault", label: "Fault" },
  { to: "/check", label: "Check" },
  { to: "/consume", label: "Consume" },
  { to: "/offer", label: "Offer" },
  { to: "/ready", label: "Readiness" },
] as const;

export function Shell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="min-h-screen lg:pl-60">
      <aside
        className={`fixed inset-y-0 left-0 z-20 w-60 border-r border-line bg-paper px-4 py-6 ${open ? "block" : "hidden"} lg:block`}
      >
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Q-VITRN</p>
        <p className="mt-1 font-serif text-xl">Papers</p>
        <nav className="mt-4 flex flex-col gap-2">
          {papers.map((item) =>
            "to" in item ? (
              <Link key={item.label} to={item.to} className="block" onClick={() => setOpen(false)}>
                <span className="font-serif text-lg">{item.label}</span>
                <span className="block font-mono text-xs text-muted">{item.note}</span>
              </Link>
            ) : (
              <a key={item.label} href={item.href} className="block" target="_blank" rel="noreferrer">
                <span className="font-serif text-lg">{item.label}</span>
                <span className="block font-mono text-xs text-muted">{item.note}</span>
              </a>
            ),
          )}
        </nav>
        <p className="mt-8 font-mono text-xs tracking-widest text-muted uppercase">Desk</p>
        <nav className="mt-3 flex flex-col gap-1">
          {desk.map((item) => (
            <Link key={item.to} to={item.to} className="font-mono text-sm" onClick={() => setOpen(false)}>
              {item.label}
            </Link>
          ))}
        </nav>
      </aside>
      <button
        type="button"
        className="fixed top-3 left-3 z-30 min-h-11 border border-ink bg-paper px-3 font-mono text-xs lg:hidden"
        onClick={() => setOpen((value) => !value)}
      >
        {open ? "Close" : "Papers"}
      </button>
      <div className="min-h-screen">{children}</div>
    </div>
  );
}
