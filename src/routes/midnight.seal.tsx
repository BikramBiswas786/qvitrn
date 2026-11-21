import { createFileRoute } from "@tanstack/react-router";
import { MidnightProduct } from "@/seats/midnight/product";

export const Route = createFileRoute("/midnight/seal")({
  head: () => ({ meta: [{ title: "Seal · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightProduct kind="seal" />,
});
