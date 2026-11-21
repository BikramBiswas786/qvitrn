import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/job")({
  head: () => ({ meta: [{ title: "job · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="job" />,
});
