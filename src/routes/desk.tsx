import { createFileRoute } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useSeat } from "@/components/qvitrn/seat-bar";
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
  const seat = useSeat();
  const initial = Route.useLoaderData();
  if (seat.chain === "starknet") {
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-10" data-page="desk">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Starknet Sepolia</p>
        <h1 className="font-serif text-4xl">The desk account submits.</h1>
        <p className="text-sm">Open Start and press Run. This page does not open another seat's circuit.</p>
      </main>
    );
  }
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
