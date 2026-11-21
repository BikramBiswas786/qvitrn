import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { SeatFrame, type SeatNavItem } from "@/components/site/seat-frame";
import { SEAT_INFO } from "@/lib/seats/route";

const NAV: SeatNavItem[] = [
  { to: "/starknet", label: "Home", note: "Person 2 · Starknet Sepolia" },
  { to: "/starknet/start", label: "Start here", note: "Sign here, desk submits on Sepolia" },
  { to: "/starknet/guide", label: "Guide", note: "Steps for Person 2" },
  { to: "/starknet/products", label: "Products", note: "Seal, verify, stamp" },
  { to: "/starknet/seal", label: "Seal files", note: "ML-DSA-65 in this browser" },
  { to: "/starknet/verify", label: "Verify", note: "Check a Person 2 seal" },
  { to: "/starknet/action-guard", label: "Action Guard", note: "Synthetic demo, or a repository desk", featured: true },
  { to: "/starknet/recovery", label: "Recovery Lab", note: "Local rehearsal. Not a wallet restore.", featured: true },
  { to: "/starknet/demos", label: "Demos", note: "One seal over the demo list" },
  { to: "/starknet/rails", label: "Sepolia rail", note: "Hashes Voyager listed" },
];

export function StarknetShell({ children }: { children: ReactNode }) {
  return (
    <SeatFrame
      seat={SEAT_INFO.starknet}
      nav={NAV}
      banner={
        <>
          Person 2 · Starknet Sepolia · ML-DSA-65 signs in this browser · the desk account submits · not mainnet ·{" "}
          <Link className="text-[#1a0d09] underline" to="/starknet/start">Open the steps</Link>
        </>
      }
      footer="Person 2 · Starknet Sepolia only. ML-DSA-65 signs in this browser. The server verifies that signature; the desk account then writes the statement and the signature binding as readable Approval events on its own test rail (no token moves). That transaction uses the desk's ordinary key. Not mainnet. provesHardware = false · qrng = false."
    >
      {children}
    </SeatFrame>
  );
}
