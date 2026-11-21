import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/escrow")({
  head: () => ({ meta: [{ title: "escrow · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="escrow" />,
});
