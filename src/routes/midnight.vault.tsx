import { createFileRoute } from "@tanstack/react-router";
import { MidnightProduct } from "@/seats/midnight/product";

export const Route = createFileRoute("/midnight/vault")({
  head: () => ({ meta: [{ title: "Vault · Midnight Preview · Q-VITRN" }] }),
  component: () => <MidnightProduct kind="vault" />,
});
