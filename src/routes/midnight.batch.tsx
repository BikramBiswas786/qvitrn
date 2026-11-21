import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/batch")({
  head: () => ({ meta: [{ title: "batch · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="batch" />,
});
