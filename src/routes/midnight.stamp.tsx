import { createFileRoute } from "@tanstack/react-router";
import { MidnightProduct } from "@/seats/midnight/product";

export const Route = createFileRoute("/midnight/stamp")({
  head: () => ({ meta: [{ title: "Stamp · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightProduct kind="stamp" />,
});
