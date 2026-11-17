import { createFileRoute } from "@tanstack/react-router";
import { ActionGuardPage } from "@/components/actionguard/page";
import { RailAnchor } from "@/components/qvitrn/rail-anchor";

export const Route = createFileRoute("/action-guard/")({
  component: ActionGuardRoute,
});

function ActionGuardRoute() {
  return (
    <>
      <div className="mx-auto w-full max-w-5xl px-4 pt-6">
        <p className="mb-3 text-sm">Action Guard runs on the chain selected in the bar. Person 1 is Midnight Preview. The desk below is the local policy check. It is not a Hedera instruction when Midnight is selected.</p>
        <RailAnchor kind="action-guard" label="Action Guard" />
      </div>
      <ActionGuardPage />
    </>
  );
}
