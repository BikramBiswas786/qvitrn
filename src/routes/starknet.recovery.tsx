import { createFileRoute } from "@tanstack/react-router";
import { StarknetRecoveryPage } from "@/seats/starknet/pages/hubs";

export const Route = createFileRoute("/starknet/recovery")({
  head: () => ({ meta: [{ title: "Recovery · Starknet Sepolia · Q-VITRN" }] }),
  component: StarknetRecoveryPage,
});
