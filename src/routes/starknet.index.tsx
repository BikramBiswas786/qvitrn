import { createFileRoute } from "@tanstack/react-router";
import { StarknetHomePage } from "@/seats/starknet/pages/hubs";

export const Route = createFileRoute("/starknet/")({
  head: () => ({ meta: [{ title: "Person 2 · Starknet Sepolia · Q-VITRN" }] }),
  component: StarknetHomePage,
});
