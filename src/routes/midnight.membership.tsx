import { createFileRoute } from "@tanstack/react-router";
import { MidnightMembershipPage } from "@/seats/midnight/pages/membership";

export const Route = createFileRoute("/midnight/membership")({
  head: () => ({ meta: [{ title: "Membership · Midnight Preview · Q-VITRN" }] }),
  component: MidnightMembershipPage,
});
