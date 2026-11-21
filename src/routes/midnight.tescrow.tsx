import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/tescrow")({
  head: () => ({ meta: [{ title: "tescrow · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="tescrow" />,
});
