import { createFileRoute } from "@tanstack/react-router";
import { StarknetStartPage } from "@/seats/starknet/pages/hubs";

export const Route = createFileRoute("/starknet/start")({
  head: () => ({ meta: [{ title: "Start · Starknet Sepolia · Q-VITRN" }] }),
  component: StarknetStartPage,
});
