import { createFileRoute } from "@tanstack/react-router";
import { MidnightRailsPage } from "@/seats/midnight/pages/rails";

export const Route = createFileRoute("/midnight/rails")({
  head: () => ({ meta: [{ title: "Preview rail · Q-VITRN" }] }),
  component: MidnightRailsPage,
});
