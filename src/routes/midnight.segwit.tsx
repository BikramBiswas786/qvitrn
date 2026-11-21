import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/segwit")({
  head: () => ({ meta: [{ title: "segwit · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="segwit" />,
});
