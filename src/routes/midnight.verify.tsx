import { createFileRoute } from "@tanstack/react-router";
import { MidnightProduct } from "@/seats/midnight/product";

export const Route = createFileRoute("/midnight/verify")({
  head: () => ({ meta: [{ title: "Verify · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightProduct kind="verify" />,
});
