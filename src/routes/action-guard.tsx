import { Outlet, createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/action-guard")({
  component: ActionGuardLayout,
});

function ActionGuardLayout() {
  return <Outlet />;
}
