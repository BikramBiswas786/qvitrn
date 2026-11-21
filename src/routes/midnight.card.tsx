import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/card")({
  head: () => ({ meta: [{ title: "card · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="card" />,
});
