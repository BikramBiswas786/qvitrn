import { createFileRoute } from "@tanstack/react-router";
import { MidnightProductsPage } from "@/seats/midnight/pages/hubs";

export const Route = createFileRoute("/midnight/products")({
  head: () => ({ meta: [{ title: "Products · Midnight Preview · Q-VITRN" }] }),
  component: MidnightProductsPage,
});
