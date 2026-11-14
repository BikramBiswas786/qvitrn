import { createFileRoute, redirect } from "@tanstack/react-router";

// Old path kept working: links to /starstream land on /borrowed.
export const Route = createFileRoute("/starstream")({
  beforeLoad: () => {
    throw redirect({ to: "/borrowed", statusCode: 301 });
  },
});
