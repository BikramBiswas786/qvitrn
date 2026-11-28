import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { SERVICE_PRICE_QVUSD as SERVICE_PRICE } from "@/lib/qvitrn/wallet";
import { TOPIC_ID } from "@/lib/qvitrn/constants";
import { FAUCET_ID, GATE_ID, GATE_V1_ID, LEGACY_ONBOARD_TOPICS, ONBOARD_CREDIT, ONBOARD_HBAR, ONBOARD_QVUSD, ONBOARD_TOPIC_ID } from "@/lib/qvitrn/onboard-core.mjs";
import { FaucetPanel, useUserWallet, WalletBar } from "@/components/qvitrn/quick-run";
import { runRecipe } from "@/lib/qvitrn/recipe-runner";
import { EvidenceLinks } from "@/components/qvitrn/evidence";
import { RECIPES, type Evidence, type RecipeResult } from "@/lib/qvitrn/recipes";

export const Route = createFileRoute("/start")({ component: StartPage });

type Run = { state: "idle" | "running" | "ok" | "fail"; step?: string; result?: RecipeResult; error?: string; refunds?: Evidence[] };

function StartPage() {
  const w = useUserWallet();
  const { evm, status, busy } = w;
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [allBusy, setAllBusy] = useState(false);

  async function runOne(id: string) {
    const recipe = RECIPES.find((r) => r.id === id);
    if (!recipe || !status?.accountId) return;
    setRuns((prev) => ({ ...prev, [id]: { state: "running", step: "Starting" } }));
    const onStep = (step: string) => setRuns((prev) => ({ ...prev, [id]: { state: "running", step } }));
    const out = await runRecipe(recipe, { evm, accountId: status.accountId }, onStep);
    setRuns((prev) => ({ ...prev, [id]: { state: out.ok ? "ok" : "fail", result: out.result, error: out.error, refunds: out.refunds } }));
    void w.refresh();
  }

  async function runAll() {
    setAllBusy(true);
    for (const r of RECIPES) {
      if (runs[r.id]?.state === "ok") continue;
      await runOne(r.id);
    }
    setAllBusy(false);
  }

  const ready = Boolean(status?.onboarded && status.accountId);
  const step = !evm ? 1 : !ready ? 2 : 3;
  const passed = Object.values(runs).filter((r) => r.state === "ok").length;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Start here</p>
        <h1 className="mt-2 font-serif text-4xl">Sign with a post-quantum key today. Free on testnet.</h1>
        <p className="mt-3 font-serif text-xl">Three steps. Test network only. QVUSD is test credit, not money.</p>
        <p className="mt-2 text-sm text-muted">Connect a wallet only if you need test credit for the paid test-network tools. The hub desks on /hub do not need a wallet.</p>
        <p className="mt-4 text-lg leading-relaxed">
          1 Connect a wallet. 2 Press Set up: the PQFaucet contract {FAUCET_ID} sends {ONBOARD_HBAR} HBAR for fees, {ONBOARD_QVUSD} QVUSD to your wallet and{" "}
          {ONBOARD_CREDIT} QVUSD of service credit, and binds a lattice (ML-DSA-65) key made in this browser. 3 Run any service. Each paid
          run costs {SERVICE_PRICE} QVUSD of credit, signed with your lattice key.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Already have testnet HBAR and the faucet will not pay this address again?{" "}
          <a className="underline" href="/swap">Swap 1 HBAR for 50 QVUSD</a>. Same transaction, or it reverts and you keep the HBAR.
          The rate is fixed. It is not a market. Testnet only. QVUSD is a test token. Every price is 1 QVUSD; if a service refuses after you paid, the credit comes back
          automatically. The gate contract {GATE_ID} cannot verify ML-DSA itself: the desk checks the lattice
          signature, the contract enforces the bound key hash, a fresh number per payment, caps and your credit, and every payment is
          receipted on topic {ONBOARD_TOPIC_ID}. You can withdraw unspent credit to your wallet at any time. Hedera itself still uses
          classical keys.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-muted">
          The gate is PQSpendGate2 {GATE_ID}: two registered desks (the operator and a backup desk) can send its calls, 2 of 3 guardians
          control the desk list, and payment income stays in the gate or goes to the faucet, not to the operator. The first gate,
          PQSpendGate {GATE_V1_ID}, is deprecated and kept readable; credit and payment numbers there were copied into the new gate once
          (receipts from before the switch stay on topic {LEGACY_ONBOARD_TOPICS.join(", ")}). After the copy the old gate was retired: it
          owes no credit and holds no QVUSD, so old credit cannot be withdrawn there as well.
        </p>
        <FaucetPanel />
        <ol className="mt-4 flex gap-2 font-mono text-xs">
          {["Connect", "Set up", "Run services"].map((label, i) => (
            <li key={label} className={`border px-2 py-1 ${step > i + 1 ? "border-ink bg-ink text-paper" : step === i + 1 ? "border-ink" : "border-line text-faint"}`}>
              {i + 1}. {label}
              {step > i + 1 ? " ✓" : ""}
            </li>
          ))}
        </ol>
      </header>

      <section className="flex flex-col gap-3 border border-line p-4">
        <h2 className="font-serif text-2xl">1. Connect · 2. Set up</h2>
        <WalletBar w={w} />
        <p className="text-sm text-muted">
          No MetaMask? The browser wallet makes a fresh testnet key and keeps it in this browser only. Do not put real funds on it. The page
          remembers your wallet on reload.
        </p>
        {ready ? <p className="font-mono text-xs">Set up ✓</p> : null}
      </section>

      <section className="flex flex-col gap-3 border border-line p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-serif text-2xl">3. Run a service</h2>
          <button type="button" className="border border-ink px-3 py-1 font-mono text-xs disabled:opacity-40" disabled={!ready || busy !== "" || allBusy} onClick={() => void runAll()}>
            {allBusy ? `Running… ${passed}/${RECIPES.length}` : `Run all ${RECIPES.length}`}
          </button>
        </div>
        {!ready ? <p className="text-sm text-muted">Finish step 2 first. Every button here works for a brand-new wallet.</p> : null}
        <ul className="flex flex-col divide-y divide-line">
          {RECIPES.map((r) => {
            const run = runs[r.id] ?? { state: "idle" };
            return (
              <li key={r.id} className="flex flex-col gap-1 py-3" data-recipe={r.id} data-state={run.state}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-serif text-lg">
                    {r.name}{" "}
                    <span className="font-mono text-xs text-muted">{r.paid ? `${SERVICE_PRICE} QVUSD` : "free"}</span>
                  </span>
                  <span className="flex gap-2">
                    <a className="font-mono text-xs underline" href={r.href}>
                      full page
                    </a>
                    <button type="button" className="border border-ink px-2 py-0.5 font-mono text-xs disabled:opacity-40" disabled={!ready || run.state === "running" || busy !== ""} onClick={() => void runOne(r.id)}>
                      {run.state === "running" ? "Running…" : run.state === "ok" ? "Run again" : run.state === "fail" ? "Retry" : "Run"}
                    </button>
                  </span>
                </div>
                <p className="text-sm text-muted">{r.what}</p>
                {run.state === "running" ? <p className="font-mono text-xs">… {run.step}</p> : null}
                {run.state === "ok" && run.result ? (
                  <>
                    <p className="text-sm">✓ {run.result.detail}</p>
                    <EvidenceLinks items={run.result.evidence} />
                  </>
                ) : null}
                {run.state === "fail" ? (
                  <>
                    <p className="text-sm text-red-700">✗ {run.error ?? run.result?.detail}</p>
                    <EvidenceLinks items={run.refunds ?? []} />
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted">
          Main topic {TOPIC_ID}. Receipts for setup and payments: topic {ONBOARD_TOPIC_ID}. Desk test keys play the second signer, worker or
          challenger where a service needs two parties; each result says so. On /bridge-fraud and /royalty-gate a second real wallet can take
          that role instead (two-wallet mode).
        </p>
      </section>
    </main>
  );
}
