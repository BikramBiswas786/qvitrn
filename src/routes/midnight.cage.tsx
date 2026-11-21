import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/cage")({
  head: () => ({ meta: [{ title: "cage · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="cage" />,
});
