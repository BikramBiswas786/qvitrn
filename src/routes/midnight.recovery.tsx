import { createFileRoute } from "@tanstack/react-router";
import { MidnightRecoveryPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/recovery")({
  head: () => ({ meta: [{ title: "Recovery · Midnight Preview · Q-VITRN" }] }),
  component: MidnightRecoveryPage,
});
