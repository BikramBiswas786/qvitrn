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
        <RailAnchor kind="recovery" label="Recovery lab" />
      </div>
      <RecoveryPage />
    </>
  );
}
