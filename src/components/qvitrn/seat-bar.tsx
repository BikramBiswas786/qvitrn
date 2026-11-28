import { Link, useRouterState } from "@tanstack/react-router";
import { SEAT_INFO, SEAT_ORDER, seatFromPath, type SeatChain, type SeatInfo } from "@/lib/seats/route";

export function networkName(chain: SeatChain) {
  return SEAT_INFO[chain].network;
}

/** The seat of the page being shown. It comes from the address, so it is the same on the server and in the browser. */
export function useSeat(): SeatInfo {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return SEAT_INFO[seatFromPath(pathname)];
}

/** Three doors. Each one opens a separate desk at its own address. Nothing is stored. */
export function SeatBar() {
  const seat = useSeat();
  return (
    <nav className="border-b border-line-dark bg-[#0d1513] px-3 py-2" data-testid="seat-bar" aria-label="Seats">
      <p className="font-mono text-[10px] tracking-widest text-mist uppercase">Three separate desks. Each one writes only its own testnet. Not mainnet.</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {SEAT_ORDER.map((chain) => {
          const item = SEAT_INFO[chain];
          const on = seat.chain === chain;
          return (
            <Link
              key={chain}
              to={item.home}
              data-seat-link={chain}
              aria-current={on ? "page" : undefined}
              className={`min-h-11 rounded-md border px-3 py-1 text-left no-underline ${on ? "border-[#e85d04] bg-[#e85d04] text-[#1a0d09]" : "border-line-dark text-foam"}`}
            >
              <span className="block font-serif text-sm leading-tight">{item.network}</span>
              <span className="block font-mono text-[10px]">{item.home === "/" ? "Public desk" : "Separate desk"}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
