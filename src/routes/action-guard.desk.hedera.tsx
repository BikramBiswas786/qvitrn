import { createFileRoute } from "@tanstack/react-router";
import { RepositoryDeskPage } from "@/components/actionguard/desk-page";
import { HederaLiveRepository } from "@/seats/hedera/action-guard-live";

export const Route = createFileRoute("/action-guard/desk/hedera")({
  head: () => ({ meta: [{ title: "Action Guard desk · Hedera · Q-VITRN" }] }),
  component: () => <RepositoryDeskPage chain="hedera" Live={HederaLiveRepository} />,
});
