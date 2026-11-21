import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/fault")({
  head: () => ({ meta: [{ title: "fault · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="fault" />,
});
