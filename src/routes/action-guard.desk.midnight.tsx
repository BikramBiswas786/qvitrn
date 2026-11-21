import { createFileRoute } from "@tanstack/react-router";
import { RepositoryDeskPage } from "@/components/actionguard/desk-page";
import { MidnightLiveRepository } from "@/seats/midnight/action-guard-live";

export const Route = createFileRoute("/action-guard/desk/midnight")({
  head: () => ({ meta: [{ title: "Action Guard desk · Midnight · Q-VITRN" }] }),
  component: () => <RepositoryDeskPage chain="midnight" Live={MidnightLiveRepository} />,
});
