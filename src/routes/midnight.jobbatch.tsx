import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/jobbatch")({
  head: () => ({ meta: [{ title: "jobbatch · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="jobbatch" />,
});
