import { createFileRoute } from "@tanstack/react-router";
import { RepositoryDeskPage } from "@/components/actionguard/desk-page";
import { StarknetLiveRepository } from "@/seats/starknet/action-guard-live";

export const Route = createFileRoute("/action-guard/desk/starknet")({
  head: () => ({ meta: [{ title: "Action Guard desk · Starknet · Q-VITRN" }] }),
  component: () => <RepositoryDeskPage chain="starknet" Live={StarknetLiveRepository} />,
});
