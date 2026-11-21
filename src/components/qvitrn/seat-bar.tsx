import { useEffect, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { SEATS, readSeat, readStoredSeatId, writeSeat, type Seat } from "@/lib/rail/client";

export function networkName(chain: Seat["chain"]) {
  if (chain === "midnight") return "Midnight Preview";
  if (chain === "starknet") return "Starknet Sepolia";
  return "Hedera testnet";
}

export function useSeatReady(): { seat: Seat; ready: boolean } {
  const [ready, setReady] = useState(false);
  const [seat, setSeat] = useState<Seat>(SEATS[0]);
  useEffect(() => {
    const sync = () => {
      setSeat(readSeat());
      setReady(true);
    };
    sync();
    window.addEventListener("qvitrn-seat", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("qvitrn-seat", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return { seat, ready: ready || Boolean(readStoredSeatId()) };
}

export function useSeat(): Seat {
  return useSeatReady().seat;
}

export function SeatBar() {
  const { seat } = useSeatReady();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  function choose(id: Seat["id"]) {
    const next = SEATS.find((item) => item.id === id) ?? SEATS[0];
    writeSeat(id);
    if (pathname.startsWith("/action-guard/desk")) {
      void navigate({ to: "/action-guard/desk/$chain", params: { chain: next.chain } });
    }
  }

  return (
    <div className="border-b border-line-dark bg-[#0d1513] px-3 py-2" data-testid="seat-bar">
      <p className="font-mono text-[10px] tracking-widest text-mist uppercase">Three people. Midnight first. Not mainnet. Writing on this page follows the person you pick.</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {SEATS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => choose(item.id)}
            className={`min-h-11 rounded-md border px-3 py-1 text-left ${seat.id === item.id ? "border-[#e85d04] bg-[#e85d04] text-[#1a0d09]" : "border-line-dark text-foam"}`}
          >
            <span className="block font-serif text-sm leading-tight">{item.name}</span>
            <span className="block font-mono text-[10px]">{networkName(item.chain)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
