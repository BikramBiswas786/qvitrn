import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/auction2")({
  head: () => ({ meta: [{ title: "auction2 · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="auction2" />,
});
