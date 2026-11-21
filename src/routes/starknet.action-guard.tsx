import { createFileRoute } from "@tanstack/react-router";
import { StarknetActionGuardPage } from "@/seats/starknet/pages/hubs";

export const Route = createFileRoute("/starknet/action-guard")({
  head: () => ({ meta: [{ title: "Action Guard · Starknet Sepolia · Q-VITRN" }] }),
  component: StarknetActionGuardPage,
});
