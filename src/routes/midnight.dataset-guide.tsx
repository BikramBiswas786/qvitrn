import { createFileRoute } from "@tanstack/react-router";
import { DatasetGuidePage } from "@/seats/midnight/dataset-guide";

export const Route = createFileRoute("/midnight/dataset-guide")({
  head: () => ({ meta: [{ title: "How to use · Sealed dataset · Midnight Preview · Q-VITRN" }] }),
  component: DatasetGuidePage,
});
