import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/attest")({
  head: () => ({ meta: [{ title: "attest · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="attest" />,
});
