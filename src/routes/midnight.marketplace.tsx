import { createFileRoute } from "@tanstack/react-router";
import { MarketplacePage } from "@/seats/midnight/marketplace";

export const Route = createFileRoute("/midnight/marketplace")({
  head: () => ({ meta: [{ title: "Post-quantum encrypted Dataset NFTs · Market · Q-VITRN" }] }),
  component: MarketplacePage,
});
