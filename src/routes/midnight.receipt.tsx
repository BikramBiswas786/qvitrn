import { createFileRoute } from "@tanstack/react-router";
import { MidnightReceiptPage } from "@/seats/midnight/pages/receipt";

export const Route = createFileRoute("/midnight/receipt")({
  head: () => ({ meta: [{ title: "Portable receipt · Midnight Preview · Q-VITRN" }] }),
  component: MidnightReceiptPage,
});
