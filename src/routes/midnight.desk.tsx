import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/desk")({
  head: () => ({ meta: [{ title: "desk · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="desk" />,
});
