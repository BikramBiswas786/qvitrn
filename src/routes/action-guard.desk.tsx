import { createFileRoute } from "@tanstack/react-router";
import { RepositoryDeskPage } from "@/components/actionguard/desk-page";

export const Route = createFileRoute("/action-guard/desk")({
  component: RepositoryDeskPage,
});
