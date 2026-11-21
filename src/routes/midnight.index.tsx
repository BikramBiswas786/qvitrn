import { createFileRoute } from "@tanstack/react-router";
import { MidnightHomePage } from "@/seats/midnight/pages/home";

export const Route = createFileRoute("/midnight/")({
  head: () => ({ meta: [{ title: "Person 1 · Midnight Preview · Q-VITRN" }] }),
  component: MidnightHomePage,
});
