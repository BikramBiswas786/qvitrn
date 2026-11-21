import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/consume")({
  head: () => ({ meta: [{ title: "consume · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="consume" />,
});
