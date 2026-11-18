import type { ReactNode } from "react";
import { MidnightProduct } from "@/components/qvitrn/midnight-product";
import { useSeat } from "@/components/qvitrn/seat-bar";

/**
 * Route-owned Midnight choice. The shell never swaps the outlet.
 * Hedera and Starknet keep the page that was passed in.
 * Midnight Preview uses the browser epoch desk for this one route.
 */
export function MidnightRoute({ kind, children }: { kind: string; children: ReactNode }) {
  const seat = useSeat();
  if (seat.chain !== "midnight") return <>{children}</>;
  return (
    <>
      <p className="mx-auto w-full max-w-3xl px-4 pt-6 text-sm" data-midnight-boundary={kind}>
        This {kind} page on Midnight Preview cuts a browser-local epoch. It does not charge QVUSD and it does not send a Hedera transaction.
        A Preview wallet transfer, if you ask for one, stores a digest. It does not verify ML-DSA. Switch the bar to Hedera testnet for the test-credit path.
      </p>
      <MidnightProduct kind={kind} />
    </>
  );
}
