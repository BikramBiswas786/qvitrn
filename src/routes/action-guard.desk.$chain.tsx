import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { RepositoryDeskPage } from "@/components/actionguard/desk-page";
import { asChain } from "@/lib/actionguard/seats/ids.mjs";
import { SEATS, writeSeat } from "@/lib/rail/client";

export const Route = createFileRoute("/action-guard/desk/$chain")({
  component: SeatDeskRoute,
});

function SeatDeskRoute() {
  const { chain: raw } = Route.useParams();
  const chain = asChain(raw);
  useEffect(() => {
    if (!chain) return;
    const seat = SEATS.find((item) => item.chain === chain);
    if (seat) writeSeat(seat.id);
  }, [chain]);
  if (!chain) return <Navigate to="/action-guard/desk" />;
  return <RepositoryDeskPage chain={chain} />;
}
