import { createFileRoute } from "@tanstack/react-router";
import { StarknetProduct } from "@/seats/starknet/product";

export const Route = createFileRoute("/starknet/seal")({
  head: () => ({ meta: [{ title: "Seal · Starknet Sepolia · Q-VITRN" }] }),
  component: () => <StarknetProduct kind="seal" />,
});
