import { createFileRoute } from "@tanstack/react-router";
import { RecoveryPage } from "@/components/recovery/page";
import { RailAnchor } from "@/components/qvitrn/rail-anchor";
import { useSeat } from "@/components/qvitrn/seat-bar";

export const Route = createFileRoute("/recovery")({
  component: RecoveryRoute,
});

function RecoveryRoute() {
  const seat = useSeat();
  return (
    <>
      <div className="mx-auto w-full max-w-5xl px-4 pt-6" data-page="recovery">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Recovery Lab · {seat.name} · rehearsal</p>
        <h2 className="mt-1 font-serif text-3xl">Rehearse a lost key. This does not restore a wallet.</h2>
        <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          <li className="border border-line px-3 py-2">
            <strong>What this page does.</strong> It runs a local guardian-recovery rehearsal on synthetic data in this browser.
          </li>
          <li className="border border-line px-3 py-2">
            <strong>What you need.</strong> This browser. No GitHub account, and no balance.
          </li>
          <li className="border border-line px-3 py-2">
            <strong>What you get.</strong> A report and files you can download. Role notes stay in this browser under the rehearsal label. Nothing is sent as a customer restore.
          </li>
        </ul>
        <ul className="mt-3 list-disc pl-5 text-sm">
          <li>{seat.chain === "midnight" ? "It does not recover a Lace or 1AM phrase." : "It does not recover a wallet seed."}</li>
          <li>{seat.chain === "midnight" ? "It does not move tNIGHT." : seat.chain === "starknet" ? "It does not move a Sepolia unit." : "It does not move HBAR or QVUSD."}</li>
          <li>A production deployment would still need separate devices, a real provider, and an operator you trust. This page is not that deployment.</li>
        </ul>
        <p className="mt-3 text-sm">
          {seat.chain === "midnight"
            ? "The buttons below ask Midnight Preview for one 1-unit tNIGHT self-transfer of this rehearsal. No epoch cut is required. Hedera is not called. This is not the recovery, and it does not open a wrap."
            : "The buttons below write this rehearsal on the selected chain. They do not restore a key."}
        </p>
        <RailAnchor kind="recovery" label="Recovery rehearsal digest" />
      </div>
      <RecoveryPage />
    </>
  );
}
