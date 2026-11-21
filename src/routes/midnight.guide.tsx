import { createFileRoute } from "@tanstack/react-router";
import { MidnightGuidePage } from "@/seats/midnight/pages/guide";

export const Route = createFileRoute("/midnight/guide")({
  head: () => ({ meta: [{ title: "Guide · Midnight Preview · Q-VITRN" }] }),
  component: MidnightGuidePage,
});
