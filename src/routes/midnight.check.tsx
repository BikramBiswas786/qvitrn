import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/check")({
  head: () => ({ meta: [{ title: "check · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="check" />,
});
