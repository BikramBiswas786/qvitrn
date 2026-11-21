import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/bridge-fraud")({
  head: () => ({ meta: [{ title: "bridge-fraud · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="bridge-fraud" />,
});
