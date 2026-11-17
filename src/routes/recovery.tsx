import { createFileRoute } from "@tanstack/react-router";
import { RecoveryPage } from "@/components/recovery/page";
import { MidnightProduct } from "@/components/qvitrn/midnight-product";
import { RailAnchor } from "@/components/qvitrn/rail-anchor";
import { useSeat } from "@/components/qvitrn/seat-bar";

export const Route = createFileRoute("/recovery")({
  component: RecoveryRoute,
});

function RecoveryRoute() {
  const seat = useSeat();
  if (seat.chain === "midnight") return <MidnightProduct kind="recovery" />;
  return (
    <>
      <div className="mx-auto w-full max-w-5xl px-4 pt-6">
        <p className="mb-3 text-sm">Recovery lab runs on the chain selected in the bar. Person 1 is Midnight Preview. The lab below is the local key drill. It is not a Hedera instruction when Midnight is selected.</p>
        <RailAnchor kind="recovery" label="Recovery lab" />
      </div>
      <RecoveryPage />
    </>
  );
}
