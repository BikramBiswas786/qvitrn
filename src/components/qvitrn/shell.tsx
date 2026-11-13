import { Link, useRouterState } from "@tanstack/react-router";
import { useState } from "react";

const product = [
  { to: "/products", label: "Products", note: "Four lines. Vault, receipt, custody, job receipts" },
  { to: "/start", label: "Start", note: "Public onboarding. One faucet, then a service" },
  { to: "/vault", label: "Vault", note: "The file is inside. Open it with the lattice key" },
  { to: "/swap", label: "Get QVUSD", note: "Swap testnet HBAR, fixed rate" },
  { to: "/seal", label: "Integrity receipt", note: "Hash only. The file stays on your computer" },
  { to: "/verify", label: "Verify", note: "Mirror only, no Q-VITRN API" },
] as const;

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
  { to: "/swap", label: "25 Get QVUSD" },
] as const;

const researchDemo = new Set([
  "/",
  "/tthreshold",
  "/relay",
  "/auction2",
  "/bridge-fraud",
  "/segwit",
  "/cage",
  "/stages",
  "/fault",
  "/consume",
  "/offer",
  "/ready",
  "/attest",
  "/build",
  "/card",
  "/field",
  "/method",
  "/path",
  "/starstream",
  "/timeline",
  "/why",
  "/books",
]);

export function Shell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = useRouterState({ select: (s) => s.location.pathname });
  if (path === "/pitch") return <>{children}</>;
  const isDemo = researchDemo.has(path);

  return (
    <div className="min-h-screen lg:pl-60">
      <aside className={`fixed inset-y-0 left-0 z-20 flex w-60 flex-col border-r border-line bg-paper ${open ? "flex" : "hidden"} lg:flex`}>
        <div className="shrink-0 border-b border-ink px-4 py-4">
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Q-VITRN</p>
          <Link to="/pitch" className="mt-3 block border border-ink p-2" onClick={() => setOpen(false)}>
            <span className="font-serif text-lg">Pitch</span>
            <span className="block font-mono text-xs text-muted">Mechanism, sizes, market, twenty-four uses</span>
          </Link>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <nav className="flex flex-col gap-2 border border-ink p-2" data-nav="product">
          {product.map((item) => (
            <Link key={item.to} to={item.to} className="block" onClick={() => setOpen(false)}>
              <span className="font-serif text-lg">{item.label}</span>
              <span className="block font-mono text-xs text-muted">{item.note}</span>
            </Link>
          ))}
        </nav>
        <p className="mt-6 font-mono text-xs tracking-widest text-muted uppercase">Action Guard</p>
        <nav className="mt-2 flex flex-col gap-1 border border-ink p-2">
          <Link to="/action-guard" className="block" onClick={() => setOpen(false)}>
            <span className="font-serif text-lg">Action Guard</span>
            <span className="block font-mono text-xs text-muted">Public test on a mock provider. Does not write this repo.</span>
          </Link>
          <Link to="/recovery" className="block" onClick={() => setOpen(false)}>
            <span className="font-serif text-lg">Recovery lab</span>
            <span className="block font-mono text-xs text-muted">Synthetic file-key recovery. One process unless you move the public cards.</span>
          </Link>
          <Link to="/evidence" className="block" onClick={() => setOpen(false)}>
            <span className="font-serif text-lg">Evidence and gates</span>
            <span className="block font-mono text-xs text-muted">What passed in a local run. Audit and a three-device ceremony stay unknown.</span>
          </Link>
        </nav>
        <p className="mt-6 font-mono text-xs tracking-widest text-muted uppercase">Demos</p>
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
        <p className="mt-8 font-mono text-xs tracking-widest text-muted uppercase">Demos (desk services)</p>
        <nav className="mt-3 flex flex-col gap-1" data-nav="demos">
          {desk.map((item) => (
            <Link key={item.to} to={item.to} className="font-mono text-sm" onClick={() => setOpen(false)}>
              {item.label}
              {researchDemo.has(item.to) ? <span className="text-[10px] tracking-widest text-muted uppercase"> Demo</span> : null}
            </Link>
          ))}
        </nav>
        </div>
      </aside>
      <button type="button" className="fixed top-3 left-3 z-30 min-h-11 border border-ink bg-paper px-3 font-mono text-xs lg:hidden" onClick={() => setOpen((value) => !value)}>
        {open ? "Close" : "Menu"}
      </button>
      <div className="min-h-screen">
        <p className="border-b border-ink bg-paper py-2 pr-4 pl-24 text-center font-mono text-xs lg:pl-4" data-testid="onboard-bar">
          New here? <Link className="underline" to="/pitch">Pitch</Link>
          {" · "}
          <Link className="underline" to="/start">Public onboarding</Link>
          {" · "}
          <Link className="underline" to="/swap">Swap testnet HBAR for QVUSD</Link>
          {" · "}
          <Link className="underline" to="/vault">Vault holds the file</Link>
          {" · "}
          <Link className="underline" to="/action-guard">Action Guard test</Link>
          {" · "}
          <Link className="underline" to="/recovery">Recovery lab</Link>
          {" · "}
          <Link className="underline" to="/evidence">Gates</Link>
          . Testnet credit is not a dollar. Network HBAR is separate. No commercial invoice.
        </p>
        {isDemo ? (
          <p className="border-b border-line bg-paper px-4 py-2 text-center font-mono text-xs" data-testid="demo-banner">
            Demo service (testnet). The sealed file is the vault: <Link className="underline" to="/vault">Vault</Link>
            . The hash receipt is separate: <Link className="underline" to="/seal">Integrity receipt</Link>
          </p>
        ) : null}
        {children}
      </div>
    </div>
  );
}
