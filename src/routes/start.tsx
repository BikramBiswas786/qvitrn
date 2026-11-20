import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SERVICE_PRICE_QVUSD as SERVICE_PRICE } from "@/lib/qvitrn/wallet";
import { TOPIC_ID } from "@/lib/qvitrn/constants";
import { FAUCET_ID, GATE_ID, GATE_V1_ID, LEGACY_ONBOARD_TOPICS, ONBOARD_CREDIT, ONBOARD_HBAR, ONBOARD_QVUSD, ONBOARD_TOPIC_ID } from "@/lib/qvitrn/onboard-core.mjs";
import { FaucetPanel, useUserWallet, WalletBar } from "@/components/qvitrn/quick-run";
import { runRecipe } from "@/lib/qvitrn/recipe-runner";
import { EvidenceLinks } from "@/components/qvitrn/evidence";
import { RECIPES, type Evidence, type RecipeResult } from "@/lib/qvitrn/recipes";
import { MidnightWallet, ensureMidnightWatch, midnightAnchorGate, midnightWalletConnected, submitAnchorFromWallet } from "@/components/qvitrn/midnight-wallet";
import { epochSeal } from "@/lib/midnight/epoch.mjs";
import { postRail, readSeat, sha384Hex, SEATS, writeSeat, type Seat } from "@/lib/rail/client";

const MIDNIGHT_WHAT: Record<string, string> = {
  stamp: "Sign the text in this browser with both families. A Preview transfer spends tNIGHT and does not carry the digest.",
  desk: "Seal the circuit note with a fresh epoch. This page does not claim a quantum device.",
  batch: "Fold the lines into one statement. Both signatures have to verify.",
  rollup: "Seal the root and the membership line together. No token is posted.",
  job: "Seal the prompt, model, and output hash. The output bytes stay here.",
  relay: "Seal a note for another desk. Person 1 does not send a balance.",
  escrow: "Seal the holder line and the worker line. This does not move value.",
  tescrow: "Seal the three signer names. One changed name fails both checks.",
  tthreshold: "Seal the research note. This cut is not a FIPS 204 threshold signature.",
  ladder: "Seal the rung list. There is no payout on this seat.",
  custody: "Seal the auditor lines. The download is what gets recomputed.",
  migrate: "The new lattice key is inside this cut. The secret is not in the download.",
  guard: "The spend text has to pass ML-DSA-65 and SLH-DSA. One family is not enough.",
  jobbatch: "Seal four job hashes as one statement. The split note is text, not a payout.",
  attest: "Seal a header digest you paste. This page does not fetch another chain.",
  auction2: "Seal the bid text. A changed bid is a different epoch.",
  bridge: "Seal two header claims. A third claim needs a new cut. Nothing is slashed.",
  royalty: "Seal the checkpoint line and the royalty line together. There is no payout.",
  witness: "The witness is the two signatures in the download. Anyone can recheck them.",
  cage: "Seal the exit note. There is no admin key on this page.",
  check: "Recheck a downloaded epoch file. No remote mirror is asked.",
  consume: "Seal a digest as used. A second cut is a new epoch, not a balance.",
  fault: "A line that was not in the set fails after you flip one chain byte.",
  offer: "Seal the exact quote text. An edit is a different statement.",
};

export const Route = createFileRoute("/start")({ component: StartPage });

type Run = { state: "idle" | "running" | "ok" | "fail"; step?: string; result?: RecipeResult; error?: string; refunds?: Evidence[]; url?: string; tx?: string; sealJson?: string; anchor?: string };

function StartPage() {
  const w = useUserWallet();
  const { evm, status, busy } = w;
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [allBusy, setAllBusy] = useState(false);
  const [seat, setSeat] = useState<Seat>(SEATS[0]);
  const [walletOn, setWalletOn] = useState(false);
  const [anchorReady, setAnchorReady] = useState(false);
  const [anchorLine, setAnchorLine] = useState("");

  useEffect(() => {
    const sync = () => setSeat(readSeat());
    sync();
    window.addEventListener("qvitrn-seat", sync);
    const syncWallet = () => {
      setWalletOn(midnightWalletConnected());
      const next = midnightAnchorGate();
      setAnchorReady(next.ready);
      setAnchorLine(next.line);
    };
    ensureMidnightWatch();
    syncWallet();
    window.addEventListener("qvitrn-midnight-wallet", syncWallet);
    return () => {
      window.removeEventListener("qvitrn-seat", sync);
      window.removeEventListener("qvitrn-midnight-wallet", syncWallet);
    };
  }, []);

  const hedera = seat.chain === "hedera";
  const network = seat.chain === "midnight" ? "Midnight Preview" : seat.chain === "starknet" ? "Starknet Sepolia" : "Hedera testnet";

  async function runBrowser(id: string, name: string, what: string) {
    setRuns((prev) => ({ ...prev, [id]: { state: "running", step: "Cutting an epoch in this browser" } }));
    await new Promise((resolve) => setTimeout(resolve, 40));
    try {
      const { publicSeal } = epochSeal(`${name}\n${what}`);
      const ok = Boolean(publicSeal.mlDsa65.verified && publicSeal.slhDsaSha2_128s.verified && publicSeal.wots.verified);
      setRuns((prev) => ({
        ...prev,
        [id]: {
          state: ok ? "ok" : "fail",
          sealJson: JSON.stringify(publicSeal, null, 2),
          result: {
            ok,
            detail: ok
              ? "Cut in this browser. ML-DSA-65 verified. SLH-DSA-SHA2-128s verified. The hash chain verified. This is not a Preview transaction."
              : "The browser cut did not verify. Nothing was sent.",
            evidence: [],
          },
        },
      }));
    } catch {
      setRuns((prev) => ({ ...prev, [id]: { state: "fail", error: "The browser could not cut this epoch. Nothing was sent." } }));
    }
  }

  async function runOnChain(id: string, name: string) {
    setRuns((prev) => ({ ...prev, [id]: { ...(prev[id] ?? { state: "idle" }), state: "running", step: seat.chain === "midnight" ? "Asking the connected wallet" : `Writing ${name} on ${network}` } }));
    try {
      if (seat.chain === "midnight") {
        let statement = "";
        try {
          statement = String(JSON.parse(runs[id]?.sealJson || "{}").statement || "").toLowerCase();
        } catch {
          statement = "";
        }
        if (!/^[0-9a-f]{64}$/.test(statement)) {
          setRuns((prev) => ({
            ...prev,
            [id]: { ...(prev[id] ?? { state: "idle" }), state: prev[id]?.sealJson ? "fail" : "fail", error: "Cut the epoch first. The anchor binds that 32-byte statement. Nothing was submitted." },
          }));
          return;
        }
        const walletResult = await submitAnchorFromWallet(statement);
        setRuns((prev) => {
          const prior = prev[id] ?? { state: "idle" as const };
          const kept = Boolean(prior.sealJson);
          return {
            ...prev,
            [id]: {
              ...prior,
              state: kept ? prior.state : walletResult.ok ? "ok" : "fail",
              tx: walletResult.tx,
              url: walletResult.url,
              anchor: walletResult.detail,
              result: kept ? prior.result : walletResult.ok ? { ok: true, detail: walletResult.detail, evidence: [] } : prior.result,
              error: walletResult.ok || kept ? undefined : walletResult.detail,
            },
          };
        });
        return;
      }
      const digest = await sha384Hex(`${id}|${seat.chain}|${name}|${Date.now()}`);
      const result = await postRail({ action: "anchor", kind: id, label: name, digest, amount: 1 });
      setRuns((prev) => ({
        ...prev,
        [id]: result.ok
          ? { state: "ok", tx: result.tx, url: result.url, result: { ok: true, detail: result.detail, evidence: [] } }
          : { state: "fail", error: result.detail },
      }));
    } catch {
      setRuns((prev) => ({ ...prev, [id]: { state: "fail", error: "The desk could not reach the selected chain." } }));
    }
  }

  async function runOne(id: string) {
    const recipe = RECIPES.find((r) => r.id === id);
    if (!recipe) return;
    if (seat.chain === "midnight") {
      await runBrowser(recipe.id, recipe.name, MIDNIGHT_WHAT[recipe.id] ?? recipe.what);
      return;
    }
    if (!hedera) {
      await runOnChain(recipe.id, recipe.name);
      return;
    }
    if (!status?.accountId) return;
    setRuns((prev) => ({ ...prev, [id]: { state: "running", step: "Starting" } }));
    const onStep = (step: string) => setRuns((prev) => ({ ...prev, [id]: { state: "running", step } }));
    const out = await runRecipe(recipe, { evm, accountId: status.accountId }, onStep);
    setRuns((prev) => ({ ...prev, [id]: { state: out.ok ? "ok" : "fail", result: out.result, error: out.error, refunds: out.refunds } }));
    void w.refresh();
  }

  async function runAll() {
    setAllBusy(true);
    if (!hedera) {
      await runOnChain("all-services", RECIPES.map((r) => r.name).join(", "));
      setAllBusy(false);
      return;
    }
    for (const r of RECIPES) {
      if (runs[r.id]?.state === "ok") continue;
      await runOne(r.id);
    }
    setAllBusy(false);
  }

  const ready = hedera ? Boolean(status?.onboarded && status.accountId) : true;
  const passed = Object.values(runs).filter((r) => r.state === "ok").length;
  const step = hedera ? (!evm ? 1 : !ready ? 2 : 3) : seat.chain === "midnight" ? (walletOn ? 3 : passed > 0 ? 2 : 1) : 3;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10" data-page="start">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Start here · {seat.name} · {network}</p>
        <h1 className="mt-2 font-serif text-4xl">Start on the chain you actually selected.</h1>
        <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-3" data-testid="start-chains">
          {SEATS.map((item) => (
            <li key={item.id} className={`border px-3 py-2 ${seat.id === item.id ? "border-ink" : "border-line"}`}>
              <p className="font-serif text-lg">{item.name}</p>
              <p className="mt-1">{seat.id !== item.id ? "Switch to this seat. Its pages stay on their own desk." : item.chain === "midnight" ? "Cut an epoch in this browser. A Preview wallet is optional." : item.chain === "starknet" ? "The desk account submits on Sepolia." : "Connect a wallet, press Set up, then run a service."}</p>
              <button type="button" className="mt-2 min-h-11 border border-ink px-2 font-mono text-xs disabled:opacity-40" disabled={seat.id === item.id} onClick={() => writeSeat(item.id)}>
                {seat.id === item.id ? "Selected" : `Use ${item.name}`}
              </button>
            </li>
          ))}
        </ul>
        {hedera ? (
          <>
            <p className="mt-3 font-serif text-xl">Three steps. No HBAR of your own, nothing to install.</p>
            <p className="mt-4 text-lg leading-relaxed">
              Person 3 is Hedera testnet. 1 Connect a wallet. 2 Press Set up: the PQFaucet contract {FAUCET_ID} sends {ONBOARD_HBAR} HBAR for fees, {ONBOARD_QVUSD} QVUSD to your wallet and{" "}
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
          </>
        ) : (
          <>
            <p className="mt-3 font-serif text-xl">
              {seat.chain === "midnight"
                ? "The epoch is cut in this browser. A Preview wallet is optional. Nothing on mainnet."
                : `${seat.name} runs a desk-submitted action on ${network}. Nothing on mainnet.`}
            </p>
            <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
              <li className="border border-line px-3 py-2"><strong>What this page does.</strong> {seat.chain === "midnight" ? "It cuts one epoch per service in this browser. A connected wallet can also send one native transfer." : "It asks the desk account to submit one Sepolia action."}</li>
              <li className="border border-line px-3 py-2"><strong>What you need.</strong> {seat.chain === "midnight" ? "Nothing for the cut. Lace or 1AM, Preview, and DUST only if you press Anchor." : "Nothing in your browser wallet. The desk key pays the Sepolia fee. This is testnet only."}</li>
              <li className="border border-line px-3 py-2"><strong>What you get.</strong> {seat.chain === "midnight" ? "A verified seal you can download. An explorer link only if you anchored and the indexer returned a hash." : "A Voyager link after Sepolia lists the transaction. The post-quantum signature stays in this browser."}</li>
            </ul>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              {seat.chain === "midnight"
                ? "Two paths, and both run. Press Run below to cut an epoch with no extension. Seal, Verify, Vault, and Membership do the same. Anchor is separate: it asks a connected wallet for one native transfer of 1 tNIGHT to your own address. The faucet and Generate DUST happen in the wallet, not inside this page."
                : "A browser Starknet wallet is not required for this desk path. The desk account submits on Sepolia."}
            </p>
            {seat.chain === "midnight" ? (
              <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2" data-testid="midnight-paths">
                <a className="border border-ink px-3 py-2 no-underline" href="/seal">Open Seal and cut an epoch</a>
                <a className="border border-line px-3 py-2 no-underline" href="/membership">Open the allowlist desk</a>
              </div>
            ) : null}
            {seat.chain === "midnight" ? <div className="mt-4"><MidnightWallet /></div> : null}
          </>
        )}
        <ol className="mt-4 flex gap-2 font-mono text-xs">
          {(hedera ? ["Connect", "Set up", "Run services"] : seat.chain === "midnight" ? ["Run in this browser", "Keep the seal", "Optional Preview wallet"] : ["Desk account", "Testnet only", "Run a service"]).map((label, i) => (
            <li key={label} className={`border px-2 py-1 ${step > i + 1 ? "border-ink bg-ink text-paper" : step === i + 1 ? "border-ink" : "border-line text-faint"}`}>
              {i + 1}. {label}
              {step > i + 1 ? " ✓" : ""}
            </li>
          ))}
        </ol>
      </header>

      {hedera ? (
        <section className="flex flex-col gap-3 border border-line p-4">
          <h2 className="font-serif text-2xl">1. Connect · 2. Set up</h2>
          <WalletBar w={w} />
          <p className="text-sm text-muted">
            No MetaMask? The browser wallet makes a fresh testnet key and keeps it in this browser only. Do not put real funds on it. The page
            remembers your wallet on reload.
          </p>
          {ready ? <p className="font-mono text-xs">Set up ✓</p> : null}
        </section>
      ) : null}

      <section className="flex flex-col gap-3 border border-line p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-serif text-2xl">{hedera ? "3. Run a service" : `Run a service on ${network}`}</h2>
          <button type="button" className="border border-ink px-3 py-1 font-mono text-xs disabled:opacity-40" disabled={!ready || busy !== "" || allBusy || (seat.chain === "midnight" && !anchorReady)} onClick={() => void runAll()}>
            {allBusy ? `Running… ${passed}/${hedera ? RECIPES.length : 1}` : hedera ? `Run all ${RECIPES.length}` : seat.chain === "midnight" ? "Anchor once on Preview" : "Anchor every service once"}
          </button>
        </div>
        {!ready && hedera ? (
          <p className="text-sm text-muted" data-testid="start-blocked">
            {evm ? "Set up is not finished. Press Set up and wait until this address has test credit." : "Connect a Hedera wallet first. The Run buttons stay off until that wallet is connected and set up."}
          </p>
        ) : null}
        {seat.chain === "midnight" ? (
          <p className="text-sm text-muted" data-testid="midnight-run-note">
            Each Run cuts one epoch in this browser and does not wait for Preview. Anchor stays off until DUST is above zero and the indexer answers. {anchorLine}
          </p>
        ) : null}
        {seat.chain === "starknet" ? (
          <p className="text-sm text-muted">
            Each Run waits for {network}. One press is one desk submission.
          </p>
        ) : null}
        <ul className="flex flex-col divide-y divide-line">
          {RECIPES.map((r) => {
            const run = runs[r.id] ?? { state: "idle" };
            let statement = "";
            try { statement = String(JSON.parse(run.sealJson || "{}").statement || ""); } catch { statement = ""; }
            const hasStatement = /^[0-9a-f]{64}$/i.test(statement);
            return (
              <li key={r.id} className="flex flex-col gap-1 py-3" data-recipe={r.id} data-state={run.state}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-serif text-lg">
                    {r.name}{" "}
                    <span className="font-mono text-xs text-muted">{hedera ? (r.paid ? `${SERVICE_PRICE} QVUSD` : "free") : network}</span>
                  </span>
                  <span className="flex gap-2">
                    <a className="font-mono text-xs underline" href={r.href}>
                      full page
                    </a>
                    <button type="button" className="border border-ink px-2 py-0.5 font-mono text-xs disabled:opacity-40" data-testid="service-run" disabled={!ready || run.state === "running" || (hedera && busy !== "")} title={!ready ? "Connect a wallet and finish Set up first" : "Run this action"} onClick={() => void runOne(r.id)}>
                      {run.state === "running" ? "Running…" : run.state === "ok" ? "Run again" : run.state === "fail" ? "Retry" : "Run"}
                    </button>
                    {seat.chain === "midnight" ? (
                      <button type="button" className="border border-line px-2 py-0.5 font-mono text-xs disabled:opacity-40" data-testid="service-anchor" disabled={!anchorReady || run.state === "running" || !hasStatement} title={!hasStatement ? "Cut the epoch first. The anchor binds that statement." : anchorReady ? "Ask the connected wallet to authorize a transfer of this epoch statement" : anchorLine || "Waiting for DUST and the indexer"} onClick={() => void runOnChain(r.id, r.name)}>
                        Anchor
                      </button>
                    ) : null}
                  </span>
                </div>
                <p className="text-sm text-muted">{seat.chain === "midnight" ? (MIDNIGHT_WHAT[r.id] ?? "Cut this statement in the browser.") : seat.chain === "starknet" ? "The desk account submits this action on Sepolia. The post-quantum signature stays in this browser." : r.what}</p>
                {run.state === "running" ? <p className="font-mono text-xs">… {run.step}</p> : null}
                {run.state === "ok" && run.result ? (
                  <>
                    <p className="text-sm">✓ {run.result.detail}</p>
                    {run.sealJson ? (
                      <button type="button" className="w-fit border border-line px-2 py-1 font-mono text-xs" onClick={() => {
                        const blob = new Blob([run.sealJson || ""], { type: "application/json" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `${r.id}-epoch.json`;
                        a.click();
                        setTimeout(() => URL.revokeObjectURL(url), 1000);
                      }}>Download this seal</button>
                    ) : null}
                    {run.url && run.tx ? (
                      <a className="break-all font-mono text-xs underline" href={run.url} target="_blank" rel="noreferrer">{run.tx}</a>
                    ) : (
                      <EvidenceLinks items={run.result.evidence} />
                    )}
                  </>
                ) : null}
                {run.anchor ? <p className="text-sm" data-testid="anchor-note">{run.anchor}</p> : null}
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
        {hedera ? (
          <p className="text-xs text-muted">
            Main topic {TOPIC_ID}. Receipts for setup and payments: topic {ONBOARD_TOPIC_ID}. Desk test keys play the second signer, worker or
            challenger where a service needs two parties; each result says so. On /bridge-fraud and /royalty-gate a second real wallet can take
            that role instead (two-wallet mode).
          </p>
        ) : (
          <p className="text-xs text-muted">
            {seat.chain === "midnight"
              ? "Nothing on this seat is mainnet. The epoch above is a browser cut. A Preview transfer is optional and does not verify those signatures."
              : "Nothing on this seat is mainnet. The Sepolia rail is a different token from any other seat."}
          </p>
        )}
      </section>
    </main>
  );
}
