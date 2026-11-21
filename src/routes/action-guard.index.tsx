import { createFileRoute } from "@tanstack/react-router";
import { ActionGuardPage } from "@/components/actionguard/page";
import { RailAnchor } from "@/components/qvitrn/rail-anchor";
import { useSeat } from "@/components/qvitrn/seat-bar";

export const Route = createFileRoute("/action-guard/")({
  component: ActionGuardRoute,
});

function ActionGuardRoute() {
  const seat = useSeat();
  return (
    <>
      <div className="mx-auto w-full max-w-5xl px-4 pt-6" data-page="action-guard">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Action Guard · {seat.name} · not a chain merge</p>
        <h2 className="mt-1 font-serif text-3xl">A synthetic demo, and a separate repository desk.</h2>
        <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          <li className="border border-line px-3 py-2">
            <strong>What this page does.</strong> It shows a mock provider you can run with no side effects, and a form that opens one repository desk.
          </li>
          <li className="border border-line px-3 py-2">
            <strong>What you need.</strong> Nothing for the synthetic walkthrough. A repository desk needs owner/name and a passphrase that is not your GitHub password. Connect GitHub is on the desk page, after you create or open it.
          </li>
          <li className="border border-line px-3 py-2">
            <strong>What success looks like.</strong> The safe path can reach MOCK_STAGED. A workflow path stays HELD. A secret path stays DENIED. MOCK_STAGED is not a pull request, merge, commit, or deployment.
          </li>
        </ul>
        <p className="mt-3 text-sm">
          GitHub checks are published only after the GitHub App is installed with check-write permission. The synthetic buttons never call GitHub.
          {seat.chain === "midnight"
            ? " The buttons below ask Midnight Preview for one 1-unit tNIGHT self-transfer. That transfer does not carry a desk id or an evidence digest. The contract that would store both, and prove the caller is an approved signer without naming them, is seal-allow.compact. It is compiled. It has no Preview cell. Hedera is not called."
            : seat.chain === "hedera"
              ? " The buttons below write Hedera testnet topic 0.0.11345042. They do not approve a patch."
              : " The buttons below are a separate testnet write. They do not approve a patch."}
        </p>
        <RailAnchor kind="action-guard" label="Action Guard digest" />
      </div>
      <ActionGuardPage />
    </>
  );
}
