import { createFileRoute } from "@tanstack/react-router";
import { Desk } from "@/components/qvitrn/desk";
import { getDesk } from "@/lib/qvitrn/fns";

export const Route = createFileRoute("/")({
  loader: () => getDesk(),
  component: Home,
});

function Home() {
  const initial = Route.useLoaderData();
  return <Desk initial={initial} />;
}
