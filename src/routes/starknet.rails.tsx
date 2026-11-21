import { createFileRoute } from "@tanstack/react-router";
import { StarknetRailsPage } from "@/seats/starknet/pages/rails";

export const Route = createFileRoute("/starknet/rails")({
  head: () => ({ meta: [{ title: "Sepolia rail · Q-VITRN" }] }),
  component: StarknetRailsPage,
});
