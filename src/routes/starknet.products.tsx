import { createFileRoute } from "@tanstack/react-router";
import { StarknetProductsPage } from "@/seats/starknet/pages/hubs";

export const Route = createFileRoute("/starknet/products")({
  head: () => ({ meta: [{ title: "Products · Starknet Sepolia · Q-VITRN" }] }),
  component: StarknetProductsPage,
});
