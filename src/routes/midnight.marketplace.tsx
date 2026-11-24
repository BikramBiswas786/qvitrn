import { createFileRoute } from "@tanstack/react-router";
import { MarketplacePage } from "@/seats/midnight/marketplace";

export const Route = createFileRoute("/midnight/marketplace")({
  head: () => ({ meta: [{ title: "PQ Data NFT Marketplace · Midnight Preview · Q-VITRN" }] }),
  component: MarketplacePage,
});
