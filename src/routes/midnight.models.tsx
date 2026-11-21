import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/models")({
  head: () => ({ meta: [{ title: "models · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="models" />,
});
