import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/build")({
  head: () => ({ meta: [{ title: "build · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="build" />,
});
