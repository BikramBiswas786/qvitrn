import { createFileRoute } from "@tanstack/react-router";
import { Desk } from "@/components/qvitrn/desk";
import { getDesk } from "@/lib/qvitrn/fns";
import { QuickRun } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/")({
  loader: () => getDesk(),
  component: Home,
});

function Home() {
  const initial = Route.useLoaderData();
  return (
    <>
      <div className="mx-auto w-full max-w-3xl px-4 pt-6">
        <QuickRun ids={["desk"]} title="Run the desk circuit with your wallet" />
      </div>
      <Desk initial={initial} />
    </>
  );
}
