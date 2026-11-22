import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { SeatBar } from "@/components/qvitrn/seat-bar";
import type { SeatInfo } from "@/lib/seats/route";

export type SeatNavItem = { to: string; label: string; note?: string; featured?: boolean };

/**
 * Layout for a seat desk (Person 1 or Person 2). Pure UI: it does not import a chain client.
 * Every link it shows comes from the seat that renders it.
 */
export function SeatFrame({ seat, nav, banner, footer, children }: { seat: SeatInfo; nav: SeatNavItem[]; banner: ReactNode; footer: string; children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState(false);
  useEffect(() => {
    document.documentElement.dataset.qvitrn = "live";
    document.documentElement.dataset.seat = seat.chain;
    setOpen(false);
  }, [path, seat.chain]);

  const mark = (
    <Link to={seat.home} className="flex items-center gap-2 no-underline" aria-label={`Q-VITRN ${seat.name} home`}>
      <span className="grid h-8 w-8 place-items-center rounded-md bg-[#e85d04] font-mono text-sm font-medium text-[#1a0d09]">Q</span>
      <span className="leading-none">
        <span className="block font-serif text-xl text-[#ffb072]">Q-VITRN</span>
        <span className="block font-mono text-[10px] tracking-[0.18em] text-mist uppercase">{seat.name} · {seat.network}</span>
      </span>
    </Link>
  );

  return (
    <div className="min-h-screen lg:pl-72" data-seat-shell={seat.chain}>
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line-dark bg-night/95 px-3 backdrop-blur lg:hidden">
        {mark}
        <button type="button" className="min-h-11 rounded-md border border-[#e85d04] px-4 font-mono text-sm text-[#ffb072]" aria-expanded={open} aria-controls="site-drawer" onClick={() => setOpen((v) => !v)} data-testid="menu-button">
          {open ? "Close" : "Menu"}
        </button>
      </header>
      {open ? <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setOpen(false)} /> : null}
      <aside
        id="site-drawer"
        className={`fixed inset-y-0 left-0 z-40 w-[86vw] max-w-80 flex-col border-r border-line-dark bg-[#0d1513] lg:flex lg:w-72 ${open ? "flex" : "hidden"}`}
        data-testid="site-drawer"
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a")) setOpen(false);
        }}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-line-dark px-4 py-4">
          {mark}
          <button type="button" className="min-h-11 px-2 font-mono text-xs text-mist lg:hidden" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
        <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 py-4" aria-label="Main">
          {nav.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              data-nav-item={item.to}
              data-nav-featured={item.featured ? "true" : undefined}
              className={`block rounded-lg px-3 py-2 no-underline ${path === item.to ? "bg-[#e85d04] text-[#1a0d09]" : `text-foam hover:bg-panel-2 ${item.featured ? "border border-[#9a3412]" : ""}`}`}
            >
              <span className="font-serif text-lg leading-tight">
                {item.label}
                {item.featured ? <span className={`ml-2 align-middle font-mono text-[9px] tracking-widest uppercase ${path === item.to ? "" : "text-copper"}`}>Featured</span> : null}
              </span>
              {item.note ? <span className={`block font-mono text-[11px] ${path === item.to ? "text-[#1a0d09]" : "text-mist"}`}>{item.note}</span> : null}
            </Link>
          ))}
        </nav>
        <div className="shrink-0 border-t border-line-dark px-4 py-3">
          <p className="text-center font-mono text-[10px] text-faint" data-testid="seat-note">
            {seat.name} · {seat.network} · not mainnet
          </p>
        </div>
      </aside>
      <div className="flex min-h-screen min-w-0 flex-col">
        <p className="border-b border-[#9a3412] bg-[#e85d04] px-4 py-1.5 text-center font-mono text-[11px] text-[#1a0d09] [overflow-wrap:anywhere]" data-testid="onboard-bar">
          {banner}
        </p>
        <SeatBar />
        <div className="min-w-0 flex-1 overflow-x-hidden [overflow-wrap:anywhere]">{children}</div>
        <footer className="mt-12 border-t border-line-dark bg-[#0d1513] px-4 py-8 sm:px-8" data-testid="site-footer">
          <p className="mx-auto max-w-5xl font-mono text-[11px] leading-5 text-faint [overflow-wrap:anywhere]" data-testid="footer-chain">
            {footer}
          </p>
        </footer>
      </div>
    </div>
  );
}
