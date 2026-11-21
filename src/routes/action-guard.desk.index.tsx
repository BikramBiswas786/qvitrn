import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useSeatReady } from "@/components/qvitrn/seat-bar";

export const Route = createFileRoute("/action-guard/desk/")({
  component: ActionGuardDeskIndex,
});

function ActionGuardDeskIndex() {
  const { seat, ready } = useSeatReady();
  if (!ready) {
    return (
      <main className="mx-auto max-w-5xl px-4 pt-20 pb-16">
        <p className="font-mono text-xs">Checking which person is selected…</p>
      </main>
    );
  }
  return <Navigate to="/action-guard/desk/$chain" params={{ chain: seat.chain }} />;
}
