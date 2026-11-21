import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemoPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/ladder")({
  head: () => ({ meta: [{ title: "ladder · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightDemoPage kind="ladder" />,
});
