import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/relay")({
  head: () => ({ meta: [{ title: "relay · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="relay" />,
});
