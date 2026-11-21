import { createFileRoute } from "@tanstack/react-router";
import { StarknetProduct } from "@/seats/starknet/product";

export const Route = createFileRoute("/starknet/stamp")({
  head: () => ({ meta: [{ title: "Stamp · Starknet Sepolia · Q-VITRN" }] }),
  component: () => <StarknetProduct kind="stamp" />,
});
