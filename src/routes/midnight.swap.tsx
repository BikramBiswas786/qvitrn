import { createFileRoute } from "@tanstack/react-router";
import { MidnightSwapPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/swap")({
  head: () => ({ meta: [{ title: "Swap · Midnight Preview · Q-VITRN" }] }),
  component: MidnightSwapPage,
});
