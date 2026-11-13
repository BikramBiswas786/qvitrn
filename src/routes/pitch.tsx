import { createFileRoute } from "@tanstack/react-router";
import { PitchDeck } from "@/components/pitch/deck";

export const Route = createFileRoute("/pitch")({
  component: PitchDeck,
});
