import { createFileRoute } from "@tanstack/react-router";
import { StarknetDemosPage } from "@/seats/starknet/pages/hubs";

export const Route = createFileRoute("/starknet/demos")({
  head: () => ({ meta: [{ title: "Demos · Starknet Sepolia · Q-VITRN" }] }),
  component: StarknetDemosPage,
});
