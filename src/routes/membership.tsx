import { createFileRoute, redirect } from "@tanstack/react-router";

/** This page lives on the Person 1 desk now. The old address still works. */
export const Route = createFileRoute("/membership")({
  beforeLoad: () => {
    throw redirect({ to: "/midnight/membership" });
  },
});
