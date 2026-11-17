import { createFileRoute } from "@tanstack/react-router";
import { RecoveryPage } from "@/components/recovery/page";
import { RailAnchor } from "@/components/qvitrn/rail-anchor";

export const Route = createFileRoute("/recovery")({
  component: RecoveryRoute,
});

function RecoveryRoute() {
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
