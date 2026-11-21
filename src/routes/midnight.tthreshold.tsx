import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/tthreshold")({
  head: () => ({ meta: [{ title: "tthreshold · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="tthreshold" />,
});
