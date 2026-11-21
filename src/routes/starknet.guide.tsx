import { createFileRoute } from "@tanstack/react-router";
import { StarknetGuidePage } from "@/seats/starknet/pages/hubs";

export const Route = createFileRoute("/starknet/guide")({
  head: () => ({ meta: [{ title: "Guide · Starknet Sepolia · Q-VITRN" }] }),
  component: StarknetGuidePage,
});
