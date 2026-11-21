import { createFileRoute } from "@tanstack/react-router";
import { MidnightDemosPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/demos")({
  head: () => ({ meta: [{ title: "Demos · Midnight Preview · Q-VITRN" }] }),
  component: MidnightDemosPage,
});
