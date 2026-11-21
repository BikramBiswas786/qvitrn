import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/royalty-gate")({
  head: () => ({ meta: [{ title: "royalty-gate · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="royalty-gate" />,
});
