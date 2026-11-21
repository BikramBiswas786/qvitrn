import { createFileRoute } from "@tanstack/react-router";
import { StarknetProduct } from "@/seats/starknet/product";

export const Route = createFileRoute("/starknet/vault")({
  head: () => ({ meta: [{ title: "Vault · Starknet Sepolia · Q-VITRN" }] }),
  component: () => <StarknetProduct kind="vault" />,
});
