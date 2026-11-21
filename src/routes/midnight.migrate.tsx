import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/migrate")({
  head: () => ({ meta: [{ title: "migrate · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="migrate" />,
});
