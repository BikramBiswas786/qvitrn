import { createFileRoute } from "@tanstack/react-router";
import { DataNftPage } from "@/seats/midnight/data-nft";

export const Route = createFileRoute("/midnight/data-nft")({
  head: () => ({ meta: [{ title: "Post-quantum encrypted Dataset NFTs · Midnight Preview · Q-VITRN" }] }),
  component: DataNftPage,
});
