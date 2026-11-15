import { createFileRoute } from "@tanstack/react-router";
import { ActionGuardPage } from "@/components/actionguard/page";

export const Route = createFileRoute("/action-guard/")({
  component: ActionGuardPage,
});
