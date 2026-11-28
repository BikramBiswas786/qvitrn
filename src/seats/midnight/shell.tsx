import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { SeatFrame, type SeatNavItem } from "@/components/site/seat-frame";
import { SEAT_INFO } from "@/lib/seats/route";
import { MIDNIGHT_DEMOS } from "./pages-list";

const NAV: SeatNavItem[] = [
  { to: "/midnight", label: "Home", note: "Person 1 · Midnight Preview" },
  { to: "/midnight/start", label: "Start here", note: "Cut an epoch in this browser" },
  { to: "/midnight/guide", label: "Guide", note: "Midnight manual, step by step" },
  { to: "/midnight/dataset-guide", label: "How to use", note: "Wallet to sealed file" },
  { to: "/midnight/products", label: "Products", note: "Seal, vault, verify, stamp" },
  { to: "/midnight/data-nft", label: "Dataset NFTs", note: "Seal a file. Key stays on this device." },
  { to: "/midnight/marketplace", label: "Dataset market", note: "List for 1, 2, or 3 tNIGHT" },
  { to: "/midnight/seal", label: "Seal files", note: "Two signature families" },
  { to: "/midnight/verify", label: "Verify", note: "Check an epoch file" },
  { to: "/midnight/action-guard", label: "Action Guard", note: "Synthetic demo, or a repository desk", featured: true },
  { to: "/midnight/recovery", label: "Recovery Lab", note: "Local rehearsal. Not a wallet restore.", featured: true },
  { to: "/midnight/membership", label: "Membership", note: "Allowlist desk. Circuit not deployed." },
  { to: "/midnight/demos", label: "Demos", note: `${MIDNIGHT_DEMOS.length} browser epochs` },
  { to: "/midnight/rails", label: "Preview rail", note: "Hashes the indexer returned" },
  { to: "/midnight/receipt", label: "Portable receipt", note: "Check one offline" },
];

export function MidnightShell({ children }: { children: ReactNode }) {
  return (
    <SeatFrame
      seat={SEAT_INFO.midnight}
      nav={NAV}
      banner={
        <>
          Person 1 · Midnight Preview · two NIST signature families in this browser · a transfer spends tNIGHT · not mainnet ·{" "}
          <Link className="text-[#1a0d09] underline" to="/midnight/start">Open the steps</Link>
        </>
      }
      footer="Person 1 · Midnight Preview only. The receipt is ML-DSA-65 and SLH-DSA over one statement, checked in the browser. A Preview self-transfer spends tNIGHT; it is not the seal. Not mainnet. provesHardware = false · qrng = false."
    >
      {children}
    </SeatFrame>
  );
}
