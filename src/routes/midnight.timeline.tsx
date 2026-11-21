import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/timeline")({
  head: () => ({ meta: [{ title: "timeline · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="timeline" />,
});
