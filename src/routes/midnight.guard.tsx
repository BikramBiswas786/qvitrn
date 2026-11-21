import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/guard")({
  head: () => ({ meta: [{ title: "guard · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="guard" />,
});
