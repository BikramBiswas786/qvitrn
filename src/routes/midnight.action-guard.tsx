import { createFileRoute } from "@tanstack/react-router";
import { MidnightActionGuardPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/action-guard")({
  head: () => ({ meta: [{ title: "Action Guard · Midnight Preview · Q-VITRN" }] }),
  component: MidnightActionGuardPage,
});
