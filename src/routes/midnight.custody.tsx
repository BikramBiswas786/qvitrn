import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/custody")({
  head: () => ({ meta: [{ title: "custody · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="custody" />,
});
