import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/offer")({
  head: () => ({ meta: [{ title: "offer · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="offer" />,
});
