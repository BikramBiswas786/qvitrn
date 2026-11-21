import { createFileRoute } from "@tanstack/react-router";
import { MidnightStartPage } from "@/seats/midnight/pages/start";

export const Route = createFileRoute("/midnight/start")({
  head: () => ({ meta: [{ title: "Start · Midnight Preview · Q-VITRN" }] }),
  component: MidnightStartPage,
});
