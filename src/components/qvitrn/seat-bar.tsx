import { useEffect, useState } from "react";
import { SEATS, readSeat, writeSeat, type Seat } from "@/lib/rail/client";

export function networkName(chain: Seat["chain"]) {
  if (chain === "midnight") return "Midnight Preview";
  if (chain === "starknet") return "Starknet Sepolia";
  return "Hedera testnet";
}

export function useSeat(): Seat {
  const [seat, setSeat] = useState<Seat>(SEATS[0]);
  useEffect(() => {
    const sync = () => setSeat(readSeat());
    sync();
    window.addEventListener("qvitrn-seat", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("qvitrn-seat", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return seat;
}

export function SeatBar() {
  const seat = useSeat();

  return (
    <div className="border-b border-line-dark bg-[#0d1513] px-3 py-2" data-testid="seat-bar">
      <p className="font-mono text-[10px] tracking-widest text-mist uppercase">Three people. Midnight first. Not mainnet. Writing on this page follows the person you pick.</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {SEATS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => writeSeat(item.id)}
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
