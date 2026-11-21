import { createFileRoute } from "@tanstack/react-router";
import { StarknetProduct } from "@/seats/starknet/product";

export const Route = createFileRoute("/starknet/verify")({
  head: () => ({ meta: [{ title: "Verify · Starknet Sepolia · Q-VITRN" }] }),
  component: () => <StarknetProduct kind="verify" />,
});
