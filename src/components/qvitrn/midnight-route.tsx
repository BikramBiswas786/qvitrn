import type { ReactNode } from "react";
import { MidnightProduct } from "@/components/qvitrn/midnight-product";
import { useSeat } from "@/components/qvitrn/seat-bar";

/**
 * Midnight-only gate. Hedera and Starknet render the page that was passed in.
 * This component does not mention another chain's token or faucet.
 */
export function MidnightRoute({ kind, children }: { kind: string; children: ReactNode }) {
  const seat = useSeat();
  if (seat.chain !== "midnight") return <>{children}</>;
  return (
    <>
      <p className="mx-auto w-full max-w-3xl px-4 pt-6 text-sm" data-midnight-boundary={kind}>
        {kind} on Midnight Preview is a browser-local epoch. A Preview transfer, if you ask for one, stores a digest. It does not verify ML-DSA.
      </p>
      <MidnightProduct kind={kind} />
    </>
  );
}
