import { Link, useRouterState } from "@tanstack/react-router";
import { useState } from "react";

const product = [
  { to: "/vault", label: "Vault", note: "Lock the file itself behind post-quantum keys" },
  { to: "/seal", label: "Integrity receipt", note: "Prove every byte. Only fingerprints leave your computer" },
  { to: "/verify", label: "Verify", note: "Check any seal from the public ledger. No need to trust us" },
  { to: "/start", label: "Start", note: "Free testnet setup, three quick steps" },
  { to: "/products", label: "Products", note: "Every tool on the desk, in one place" },
  { to: "/swap", label: "Get QVUSD", note: "Test credit for the desk. Not a dollar" },
] as const;

const papers = [
  { to: "/guide", label: "Guide", note: "Every page, step by step, with screenshots" },
  { to: "/compare", label: "Compare", note: "Property by property, against typical approaches" },
  { to: "/papers", label: "Papers", note: "Guidebook and whitepaper" },
  { href: "/papers/guidebook.pdf", label: "Guidebook", note: "The full how-to, as a PDF" },
  { href: "/papers/whitepaper.pdf", label: "Whitepaper", note: "The science and the evidence, as a PDF" },
  { href: "/papers/ledger.xlsx", label: "Ledger", note: "Every public record, in one spreadsheet" },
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
  "/borrowed",
  "/timeline",
  "/why",
  "/books",
]);

export function Shell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = useRouterState({ select: (s) => s.location.pathname });
  if (path === "/pitch") return <>{children}</>;
  const isDemo = researchDemo.has(path);
  const itemClass = (to: string) =>
    `block rounded-md px-2 py-1 text-[#1a0d09] ${path === to ? "bg-[#9a3412] text-[#fff4ec]" : "hover:bg-[#c2410c]"}`;

  return (
    <div className="min-h-screen lg:pl-60">
      <aside className={`fixed inset-y-0 left-0 z-20 flex w-60 flex-col border-r border-[#9a3412] bg-[#e85d04] text-[#1a0d09] ${open ? "flex" : "hidden"} lg:flex`}>
        <div className="shrink-0 border-b border-[#9a3412] px-4 py-4">
          <p className="font-mono text-[10px] tracking-[0.22em] uppercase">Q-Vault</p>
          <p className="mt-1 font-serif text-3xl leading-none">Legal desk</p>
          <p className="mt-2 font-serif text-sm leading-snug">Seal a copy in seconds. Open the exact same bytes whenever you need them.</p>
          <a href="/qvitrn-app.zip" download="qvitrn-app.zip" className="mt-3 block rounded-md bg-[#1a0d09] px-3 py-2 text-center text-[#ffd7b8]">
            <span className="font-serif text-lg">Download this app</span>
            <span className="block font-mono text-[11px]">qvitrn-app.zip · offline opener</span>
          </a>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
        <nav className="flex flex-col gap-1" data-nav="product">
          <Link to="/pitch" className={itemClass("/pitch")} onClick={() => setOpen(false)}>
            <span className="font-serif text-lg">Pitch</span>
            <span className="block font-mono text-[11px]">Mechanism, sizes, market, twenty-four uses</span>
          </Link>
          {product.map((item) => (
            <Link key={item.to} to={item.to} className={itemClass(item.to)} onClick={() => setOpen(false)}>
              <span className="font-serif text-lg">{item.label}</span>
              <span className="block font-mono text-[11px]">{item.note}</span>
            </Link>
          ))}
        </nav>
        <p className="mt-6 font-mono text-[10px] tracking-[0.18em] uppercase">Action Guard</p>
        <nav className="mt-2 flex flex-col gap-1">
          <Link to="/action-guard" className={itemClass("/action-guard")} onClick={() => setOpen(false)}>
            <span className="font-serif text-lg">Action Guard</span>
            <span className="block font-mono text-[11px]">Stop an AI agent before it acts. Public test on a mock provider.</span>
          </Link>
          <Link to="/recovery" className={itemClass("/recovery")} onClick={() => setOpen(false)}>
            <span className="font-serif text-lg">Recovery lab</span>
            <span className="block font-mono text-[11px]">Rehearse key recovery end to end. Synthetic data. Not an audit.</span>
          </Link>
          <Link to="/evidence" className={itemClass("/evidence")} onClick={() => setOpen(false)}>
            <span className="font-serif text-lg">Evidence and gates</span>
            <span className="block font-mono text-[11px]">Every check that passed, with the gates still open.</span>
          </Link>
        </nav>
        <p className="mt-6 font-mono text-[10px] tracking-[0.18em] uppercase">Demos</p>
        <nav className="mt-2 flex flex-col gap-1">
          {papers.map((item) =>
            "to" in item ? (
              <Link key={item.label} to={item.to} className={itemClass(item.to)} onClick={() => setOpen(false)}>
                <span className="font-serif text-lg">{item.label}</span>
                <span className="block font-mono text-[11px]">{item.note}</span>
              </Link>
            ) : (
              <a key={item.label} href={item.href} className="block rounded-md px-2 py-1 text-[#1a0d09] hover:bg-[#c2410c]" target="_blank" rel="noreferrer">
                <span className="font-serif text-lg">{item.label}</span>
                <span className="block font-mono text-[11px]">{item.note}</span>
              </a>
            ),
          )}
        </nav>
        <p className="mt-6 font-mono text-[10px] tracking-[0.18em] uppercase">Desk services</p>
        <nav className="mt-2 flex flex-col gap-0.5" data-nav="demos">
          {desk.map((item) => (
            <Link key={item.to} to={item.to} className={`rounded-md px-2 py-1 font-mono text-sm text-[#1a0d09] ${path === item.to ? "bg-[#9a3412] text-[#fff4ec]" : "hover:bg-[#c2410c]"}`} onClick={() => setOpen(false)}>
              {item.label}
              {researchDemo.has(item.to) ? <span className="text-[10px] tracking-widest uppercase"> Demo</span> : null}
            </Link>
          ))}
        </nav>
        </div>
      </aside>
      <button type="button" className="fixed top-3 left-3 z-30 min-h-11 rounded-md border border-[#9a3412] bg-[#e85d04] px-3 font-mono text-xs text-[#1a0d09] lg:hidden" onClick={() => setOpen((value) => !value)}>
        {open ? "Close" : "Menu"}
      </button>
      <div className="min-h-screen">
        <p className="border-b border-[#9a3412] bg-[#e85d04] py-2 pr-4 pl-24 text-center font-mono text-xs text-[#1a0d09] lg:pl-4" data-testid="onboard-bar">
          Live on Hedera testnet · open for pilot partners · no audit yet.{" "}
          <a className="font-serif text-sm text-[#1a0d09] underline" href="/qvitrn-app.zip" download="qvitrn-app.zip">Download this app</a>
          {" · "}
          <Link className="text-[#1a0d09] underline" to="/vault">Vault</Link>
          {" · "}
          <Link className="text-[#1a0d09] underline" to="/action-guard">Action Guard</Link>
          {" · "}
          <Link className="text-[#1a0d09] underline" to="/recovery">Recovery</Link>
        </p>
        {isDemo ? (
          <p className="border-b border-line bg-panel px-4 py-2 text-center font-mono text-xs text-mist" data-testid="demo-banner">
            Demo service (testnet). The sealed file is the vault: <Link className="text-copper underline" to="/vault">Vault</Link>
            . The hash receipt is separate: <Link className="text-copper underline" to="/seal">Integrity receipt</Link>
          </p>
        ) : null}
        {children}
      </div>
    </div>
  );
}
