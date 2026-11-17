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
        <RailAnchor kind="action-guard" label="Action Guard" />
      </div>
      <ActionGuardPage />
    </>
  );
}
