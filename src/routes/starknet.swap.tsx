import { createFileRoute } from "@tanstack/react-router";
import { StarknetSwapPage } from "@/seats/starknet/pages/hubs";

export const Route = createFileRoute("/starknet/swap")({
  head: () => ({ meta: [{ title: "Swap · Starknet Sepolia · Q-VITRN" }] }),
  component: StarknetSwapPage,
});
