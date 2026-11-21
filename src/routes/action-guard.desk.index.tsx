import { createFileRoute, Navigate } from "@tanstack/react-router";

export const Route = createFileRoute("/action-guard/desk/")({
  component: () => <Navigate to="/action-guard/desk/hedera" />,
});
