import { createFileRoute } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { Desk } from "@/components/qvitrn/desk";
import { getDesk } from "@/lib/qvitrn/fns";
import { QuickRun } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/desk")({
  loader: () => getDesk(),
  component: function MidnightGated() {
    return <MidnightRoute kind="desk"><DeskPage /></MidnightRoute>;
  },
});

function DeskPage() {
  const initial = Route.useLoaderData();
  return (
    <>
      <div className="mx-auto w-full max-w-3xl px-4 pt-6">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Demo · Hedera testnet</p>
        <h2 className="mt-1 font-serif text-4xl">Desk circuit</h2>
        <p className="mt-2 text-base">
          Re-run a small three-qubit circuit as a classical simulation in your browser, sign the intent with ML-DSA-65, and anchor its SHA-384 on the public topic. The operator recomputes the same gates and refuses the anchor if the result differs. This is a check on an ordinary computer, not quantum hardware.
        </p>
        <QuickRun ids={["desk"]} title="Run the desk circuit with your own wallet" />
      </div>
      <Desk initial={initial} />
    </>
  );
}
