import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/rollup")({
  head: () => ({ meta: [{ title: "rollup · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="rollup" />,
});
