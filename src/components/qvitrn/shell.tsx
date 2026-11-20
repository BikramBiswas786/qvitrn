import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { DEMO_PATHS, DEMO_SECTIONS, FEATURED, FOOTER, PRODUCT_SECTIONS, START, type Entry } from "@/components/site/site-map";
import { SeatBar, networkName, useSeat } from "@/components/qvitrn/seat-bar";

type GroupId = "start" | "products" | "demos";

function groupFor(path: string): GroupId | null {
  if (path === "/start" || path === "/swap") return "start";
  if (path === "/products" || PRODUCT_SECTIONS.some((s) => s.items.some((i) => i.to === path))) return "products";
  if (path === "/demos" || DEMO_SECTIONS.some((s) => s.items.some((i) => i.to === path))) return "demos";
  return null;
}

function Mark() {
  return (
    <Link to="/" className="flex items-center gap-2 no-underline" aria-label="Q-VITRN home">
      <span className="grid h-8 w-8 place-items-center rounded-md bg-[#e85d04] font-mono text-sm font-medium text-[#1a0d09]">Q</span>
      <span className="leading-none">
        <span className="block font-serif text-xl text-[#ffb072]">Q-VITRN</span>
        <span className="block font-mono text-[10px] tracking-[0.18em] text-mist uppercase">Post-quantum seals</span>
      </span>
    </Link>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const seat = useSeat();
  const network = networkName(seat.chain);
  const hedera = seat.chain === "hedera";
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<Record<GroupId, boolean>>({ start: false, products: false, demos: false });

  useEffect(() => {
    document.documentElement.dataset.qvitrn = "live";
    setOpen(false);
    const g = groupFor(path);
    if (g) setGroups((prev) => (prev[g] ? prev : { ...prev, [g]: true }));
  }, [path]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (path === "/pitch") return <>{children}</>;
  const isDemo = DEMO_PATHS.has(path);
  const toggle = (g: GroupId) => setGroups((prev) => ({ ...prev, [g]: !prev[g] }));

  const top = (to: string, label: string, note?: string, featured = false) => (
    <Link
      to={to}
      data-nav-item={to}
      data-nav-featured={featured ? "true" : undefined}
      className={`block rounded-lg px-3 py-2 no-underline ${path === to ? "bg-[#e85d04] text-[#1a0d09]" : `text-foam hover:bg-panel-2 ${featured ? "border border-[#9a3412]" : ""}`}`}
    >
      <span className="font-serif text-lg leading-tight">
        {label}
        {featured ? <span className={`ml-2 align-middle font-mono text-[9px] tracking-widest uppercase ${path === to ? "" : "text-copper"}`}>Featured</span> : null}
      </span>
      {note ? <span className={`block font-mono text-[11px] ${path === to ? "text-[#1a0d09]" : "text-mist"}`}>{note}</span> : null}
    </Link>
  );

  const sub = (item: Entry) => (
    <Link
      key={item.to}
      to={item.to}
      data-nav-item={item.to}
      className={`flex min-h-9 items-center justify-between gap-2 rounded-md py-1.5 pr-2 pl-3 text-sm no-underline ${
        path === item.to ? "bg-[#e85d04] text-[#1a0d09]" : "text-foam hover:bg-panel-2"
      }`}
    >
      <span>{item.name}</span>
      {item.badge === "Free" ? <span className={`font-mono text-[10px] uppercase ${path === item.to ? "" : "text-signal"}`}>free</span> : null}
    </Link>
  );

  const group = (id: GroupId, label: string, note: string, hub: { to: string; label: string } | null, body: React.ReactNode) => (
    <div className="rounded-lg border border-line-dark" data-nav-group={id}>
      <button
        type="button"
        aria-expanded={groups[id]}
        aria-controls={`nav-${id}`}
        onClick={() => toggle(id)}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left hover:bg-panel-2"
        data-nav-toggle={id}
      >
        <span>
          <span className="block font-serif text-lg leading-tight text-foam">{label}</span>
          <span className="block font-mono text-[11px] text-mist">{note}</span>
        </span>
        <span aria-hidden className={`font-mono text-lg text-copper transition-transform ${groups[id] ? "rotate-90" : ""}`}>
          ›
        </span>
      </button>
      {groups[id] ? (
        <div id={`nav-${id}`} className="flex flex-col gap-0.5 px-1 pb-2">
          {hub ? (
            <Link
              to={hub.to}
              data-nav-item={hub.to}
              className={`mb-1 rounded-md px-3 py-1.5 font-mono text-xs no-underline ${path === hub.to ? "bg-[#e85d04] text-[#1a0d09]" : "text-copper hover:bg-panel-2"}`}
            >
              {hub.label} →
            </Link>
          ) : null}
          {body}
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-72">
      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line-dark bg-night/95 px-3 backdrop-blur lg:hidden">
        <Mark />
        <button
          type="button"
          className="min-h-11 rounded-md border border-[#e85d04] px-4 font-mono text-sm text-[#ffb072]"
          aria-expanded={open}
          aria-controls="site-drawer"
          onClick={() => setOpen((v) => !v)}
          data-testid="menu-button"
        >
          {open ? "Close" : "Menu"}
        </button>
      </header>
      {open ? <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setOpen(false)} /> : null}

      <aside
        id="site-drawer"
        className={`fixed inset-y-0 left-0 z-40 w-[86vw] max-w-80 flex-col border-r border-line-dark bg-[#0d1513] lg:flex lg:w-72 ${open ? "flex" : "hidden"}`}
        data-testid="site-drawer"
        onClick={(e) => {
          // Any link in the drawer closes it, including a link to the page you are already on.
          if ((e.target as HTMLElement).closest("a")) setOpen(false);
        }}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-line-dark px-4 py-4">
          <Mark />
          <button type="button" className="min-h-11 px-2 font-mono text-xs text-mist lg:hidden" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
        <nav className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 py-4" aria-label="Main">
          {top("/", "Home", "What this desk is, and what it is not")}
          {top("/start", "Start here", seat.chain === "midnight" ? "Cut an epoch in this browser" : seat.chain === "starknet" ? "Desk submits on Sepolia" : "Connect, set up, then run")}
          {top("/guide", "Guide", "I want to… by chain")}
          {top("/products", "Products", "Lock, seal, verify, stamp")}
          {top("/membership", "Membership", "Allowlist desk. Browser check. Circuit not deployed.")}
          {top("/demos", "Demos", "One mechanism at a time")}
          {top("/action-guard", "Action Guard", "Synthetic demo, or a repository desk")}
          {top("/recovery", "Recovery Lab", "Local rehearsal. Not a wallet restore.")}
          {top("/rails", "Chain rails", seat.chain === "midnight" ? "Preview rail" : seat.chain === "starknet" ? "Sepolia rail" : "Hedera testnet rail")}
          {top("/bridge", "Post-quantum bridge", "Application-level. Not atomic. Not trustless.")}
          {top("/evidence", "Evidence", "What is proven, and what is not")}
          {group(
            "start",
            "Get started",
            seat.chain === "midnight" ? "Cut an epoch here. A wallet is optional." : "Free setup in one click",
            null,
            START.map((item) => sub(seat.chain === "midnight" && item.to === "/swap" ? { ...item, name: "Sealed intent" } : seat.chain === "midnight" && item.to === "/start" ? { ...item, name: "Open the desk" } : item)),
          )}
          {group(
            "products",
            "Products",
            "Lock, seal, verify, stamp",
            { to: "/products", label: "All products" },
            PRODUCT_SECTIONS.map((s) => (
              <div key={s.title} className="mt-1">
                <p className="px-3 pt-1 pb-0.5 font-mono text-[10px] tracking-[0.16em] text-faint uppercase">{s.title}</p>
                {s.items.map((item) => sub(item))}
              </div>
            )),
          )}
          {FEATURED.map((f) => (
            <div key={f.to}>{top(f.to, f.name, f.menuNote, true)}</div>
          ))}
          {group(
            "demos",
            "Demos",
            seat.chain === "midnight" ? "Browser epoch on this seat" : "Try every mechanism on testnet",
            { to: "/demos", label: "All demos on one page" },
            DEMO_SECTIONS.map((s) => (
              <div key={s.title} className="mt-1">
                <p className="px-3 pt-1 pb-0.5 font-mono text-[10px] tracking-[0.16em] text-faint uppercase">{s.title}</p>
                {s.items.map((item) => sub(item))}
              </div>
            )),
          )}
          {top("/guide", "Guide", "Where to do what, step by step")}
        </nav>
        <div className="shrink-0 border-t border-line-dark px-4 py-3">
          <Link to="/start" className="block rounded-md bg-[#e85d04] px-3 py-2 text-center font-mono text-sm text-[#1a0d09] no-underline">
            Start free
          </Link>
          <p className="mt-2 text-center font-mono text-[10px] text-faint" data-testid="seat-note">
            {seat.name} · {network} · not mainnet
          </p>
        </div>
      </aside>

      <div className="flex min-h-screen flex-col">
        <p className="border-b border-[#9a3412] bg-[#e85d04] px-4 py-1.5 text-center font-mono text-[11px] text-[#1a0d09]" data-testid="onboard-bar">
          {hedera
            ? "Person 3 · Hedera testnet · free test credit · not yet independently audited · "
            : seat.chain === "midnight"
              ? "Person 1 · Midnight Preview · two NIST signatures in this browser · a transfer spends tNIGHT and does not carry the statement · not mainnet · "
              : "Person 2 · Starknet Sepolia · the desk account submits · the signature stays in this browser · not mainnet · "}
          <Link className="text-[#1a0d09] underline" to="/start">
            {hedera ? "Start free" : "Open the steps"}
          </Link>
        </p>
        <SeatBar />
        {isDemo ? (
          <p className="border-b border-line bg-panel px-4 py-2 text-center font-mono text-xs text-mist" data-testid="demo-banner">
            {hedera
              ? "Person 3 demo on Hedera testnet. "
              : seat.chain === "midnight"
                ? "Person 1 · Midnight Preview. The browser verifies ML-DSA and SLH-DSA. The button asks for a 1-unit tNIGHT self-transfer. That transfer does not carry the statement. Hedera is not called on this seat. "
                : `${seat.name} demo anchors on ${network}. `}
            Want the file itself protected?{" "}
            <Link className="text-copper underline" to="/vault">
              Vault
            </Link>{" "}
            locks it,{" "}
            <Link className="text-copper underline" to="/seal">
              Seal files
            </Link>{" "}
            proves it. <Link className="text-copper underline" to="/demos">All demos</Link>
          </p>
        ) : null}
        <div className="flex-1">{children}</div>
        <footer className="mt-12 border-t border-line-dark bg-[#0d1513] px-4 py-8 sm:px-8" data-testid="site-footer">
          <div className="mx-auto grid max-w-5xl gap-6 sm:grid-cols-4">
            <div>
              <Mark />
              <p className="mt-3 text-sm text-mist">Seal files with NIST post-quantum signatures. Check them from the public ledger, with or without this site.</p>
            </div>
            {FOOTER.map((col) => (
              <div key={col.title}>
                <p className="font-mono text-[10px] tracking-[0.18em] text-faint uppercase">{col.title}</p>
                <ul className="mt-2 flex flex-col gap-1.5 text-sm">
                  {col.links.map((l) => (
                    <li key={l.label}>
                      {l.to ? (
                        <Link to={l.to} className="text-foam no-underline hover:text-copper">
                          {l.label}
                        </Link>
                      ) : (
                        <a href={l.href} className="text-foam no-underline hover:text-copper" target={l.href?.endsWith(".zip") ? undefined : "_blank"} rel="noreferrer">
                          {l.label}
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="mx-auto mt-8 max-w-5xl font-mono text-[11px] leading-5 text-faint" data-testid="footer-chain">
            {hedera
              ? "Person 3 · Hedera testnet only. QVUSD is test credit, not money. The Hedera account that pays network fees still uses a classical key. provesHardware = false · qrng = false. Not mainnet."
              : seat.chain === "midnight"
                ? "Person 1 · Midnight Preview. The receipt is ML-DSA-87 and SLH-DSA-SHA2-256f over one statement. Preview indexes that 32-byte statement and not the file. Checking the receipt needs no wallet. Not mainnet. provesHardware = false · qrng = false."
                : "Person 2 · Starknet Sepolia. A Run asks the desk account to submit. The post-quantum signature stays in this browser. Not mainnet. provesHardware = false · qrng = false."}
          </p>
        </footer>
      </div>
    </div>
  );
}
