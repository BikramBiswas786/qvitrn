import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SERVICE_PRICE_QVUSD as SERVICE_PRICE } from "@/lib/qvitrn/wallet";
import { TOPIC_ID } from "@/lib/qvitrn/constants";
import { GATE_ID, ONBOARD_CREDIT, ONBOARD_HBAR, ONBOARD_QVUSD, ONBOARD_TOPIC_ID } from "@/lib/qvitrn/onboard-core.mjs";
import { gateStatus, onboardBrowser, payCredit, personalSign, type GateStatus } from "@/lib/qvitrn/onboard-browser";
import { EvidenceLinks } from "@/components/qvitrn/evidence";
import { RECIPES, type Evidence, type RecipeResult } from "@/lib/qvitrn/recipes";

const HS = "https://hashscan.io/testnet";
import { metaMaskInstalled, tryBrowserWallet, tryMetaMask, walletProvider, waitReceipt, writeAccount } from "@/lib/qvitrn/wallet";

export const Route = createFileRoute("/start")({ component: StartPage });

type Run = { state: "idle" | "running" | "ok" | "fail"; step?: string; result?: RecipeResult; error?: string };

function StartPage() {
  const [evm, setEvm] = useState("");
  const [hasMetaMask, setHasMetaMask] = useState(false);
  const [status, setStatus] = useState<GateStatus | null>(null);
  const [setupNote, setSetupNote] = useState("");
  const [setupEvidence, setSetupEvidence] = useState<Evidence[]>([]);
  const [busy, setBusy] = useState("");
  const [runs, setRuns] = useState<Record<string, Run>>({});

  useEffect(() => {
    void metaMaskInstalled().then(setHasMetaMask);
  }, []);

  async function refresh(address = evm) {
    if (!address) return;
    try {
      const st = await gateStatus(address);
      if (st.status) {
        setStatus(st.status);
        if (st.status.accountId) writeAccount(st.status.accountId);
      }
    } catch {
      setSetupNote("The mirror did not answer. Press Refresh in a moment.");
    }
  }

  async function connect(kind: "metamask" | "browser") {
    setBusy("connect");
    setSetupNote("");
    try {
      const address = kind === "browser" ? await tryBrowserWallet() : await tryMetaMask();
      if (!address) {
        setSetupNote(kind === "metamask" ? "MetaMask did not return an account. Unlock it, or use the browser wallet instead." : "The browser wallet did not start.");
        return;
      }
      setEvm(address.toLowerCase());
      await refresh(address.toLowerCase());
    } catch (err) {
      setSetupNote(err instanceof Error ? err.message : "The wallet did not connect.");
    } finally {
      setBusy("");
    }
  }

  async function setup() {
    setBusy("setup");
    try {
      const r = await onboardBrowser(evm, setSetupNote);
      setSetupNote(r.detail);
      if (r.status) setStatus(r.status);
      if (r.status?.accountId) writeAccount(r.status.accountId);
      const ev: Evidence[] = [];
      if (r.fundTx) ev.push({ label: `HBAR + QVUSD sent`, tx: r.fundTx });
      if (r.bindTx) ev.push({ label: "Key bound + credit (PQSpendGate)", tx: r.bindTx, contract: GATE_ID });
      if (r.sequence) ev.push({ label: "Setup receipt", sequence: r.sequence, topic: ONBOARD_TOPIC_ID });
      setSetupEvidence(ev);
      if (r.ok) setTimeout(() => void refresh(), 5000);
    } catch (err) {
      setSetupNote(err instanceof Error ? err.message : "Setup stopped.");
    } finally {
      setBusy("");
    }
  }

  async function runOne(id: string) {
    const recipe = RECIPES.find((r) => r.id === id);
    if (!recipe || !status?.accountId) return;
    setRuns((prev) => ({ ...prev, [id]: { state: "running", step: "Starting" } }));
    const onStep = (step: string) => setRuns((prev) => ({ ...prev, [id]: { state: "running", step } }));
    try {
      const result = await recipe.run({
        accountId: status.accountId,
        evm,
        onStep,
        pay: async (service, request) => {
          onStep(`Paying ${SERVICE_PRICE} QVUSD credit (lattice-signed)`);
          return payCredit(evm, service, request, SERVICE_PRICE);
        },
        personalSign: async (message) => {
          onStep("Approve the signature in your wallet");
          return personalSign(evm, message);
        },
        sendEvm: async (tx) => {
          onStep("Approve the transaction in your wallet");
          const provider = await walletProvider();
          if (!provider?.request) throw new Error("No wallet in this browser.");
          const hash = await provider.request({ method: "eth_sendTransaction", params: [{ from: evm, ...tx }] });
          if (typeof hash !== "string") throw new Error("The wallet did not send.");
          const mined = await waitReceipt(hash);
          if (!mined.ok) throw new Error(mined.status === "timeout" ? "Still pending; check HashScan in a minute." : "The transaction failed on-chain.");
          return hash;
        },
      });
      setRuns((prev) => ({ ...prev, [id]: { state: result.ok ? "ok" : "fail", result } }));
    } catch (err) {
      setRuns((prev) => ({ ...prev, [id]: { state: "fail", error: err instanceof Error ? err.message : String(err) } }));
    }
    void refresh();
  }

  async function runAll() {
    setBusy("all");
    for (const r of RECIPES) {
      if (runs[r.id]?.state === "ok") continue;
      await runOne(r.id);
    }
    setBusy("");
  }

  const ready = Boolean(status?.onboarded && status.accountId);
  const step = !evm ? 1 : !ready ? 2 : 3;
  const passed = Object.values(runs).filter((r) => r.state === "ok").length;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Start here</p>
        <h1 className="mt-2 font-serif text-4xl">Three steps. No HBAR, no tokens, no setup needed.</h1>
        <p className="mt-4 text-lg leading-relaxed">
          1 Connect a wallet. 2 Press Set up: the desk sends {ONBOARD_HBAR} HBAR for fees, {ONBOARD_QVUSD} QVUSD to your wallet and{" "}
          {ONBOARD_CREDIT} QVUSD of service credit, and binds a lattice (ML-DSA-65) key made in this browser. 3 Run any service. Each paid
          run costs {SERVICE_PRICE} QVUSD of credit, signed with your lattice key.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Testnet only. QVUSD is a test token. The gate contract {GATE_ID} cannot verify ML-DSA itself: the desk checks the lattice
          signature, the contract enforces the bound key hash, a fresh number per payment, caps and your credit, and every payment is
          receipted on topic {ONBOARD_TOPIC_ID}. You can withdraw unspent credit to your wallet at any time. Hedera itself still uses
          classical keys.
        </p>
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
        <h2 className="font-serif text-2xl">1. Connect</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="border border-ink px-3 py-2 font-mono text-sm disabled:opacity-40" disabled={busy !== ""} onClick={() => void connect("metamask")}>
            {hasMetaMask ? "Connect MetaMask" : "MetaMask not found"}
          </button>
          <button type="button" className="border border-ink px-3 py-2 font-mono text-sm disabled:opacity-40" disabled={busy !== ""} onClick={() => void connect("browser")}>
            Use a browser wallet (testnet)
          </button>
        </div>
        <p className="text-sm text-muted">
          No MetaMask? The browser wallet makes a fresh testnet key and keeps it in this browser only. Do not put real funds on it.
        </p>
        {evm ? (
          <p className="font-mono text-xs">
            Wallet {evm}
            {status?.accountId ? (
              <>
                {" "}· account{" "}
                <a className="underline" href={`${HS}/account/${status.accountId}`} target="_blank" rel="noreferrer">
                  {status.accountId}
                </a>{" "}
                · {status.hbar.toFixed(2)} ℏ · {status.qvusd} QVUSD in wallet · {status.credit} QVUSD credit
              </>
            ) : (
              " · not on testnet yet (Set up creates it)"
            )}
          </p>
        ) : null}
      </section>

      <section className="flex flex-col gap-3 border border-line p-4">
        <h2 className="font-serif text-2xl">2. Set up</h2>
        <button type="button" className="self-start border border-ink px-3 py-2 font-mono text-sm disabled:opacity-40" disabled={!evm || busy !== "" || ready} onClick={() => void setup()}>
          {ready ? "Set up ✓" : busy === "setup" ? "Setting up…" : "Set up this wallet (free)"}
        </button>
        {setupNote ? <p className="text-sm">{setupNote}</p> : null}
        <EvidenceLinks items={setupEvidence} />
        {evm ? (
          <button type="button" className="self-start font-mono text-xs underline" onClick={() => void refresh()}>
            Refresh balances
          </button>
        ) : null}
      </section>

      <section className="flex flex-col gap-3 border border-line p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-serif text-2xl">3. Run a service</h2>
          <button type="button" className="border border-ink px-3 py-1 font-mono text-xs disabled:opacity-40" disabled={!ready || busy !== ""} onClick={() => void runAll()}>
            {busy === "all" ? `Running… ${passed}/${RECIPES.length}` : `Run all ${RECIPES.length}`}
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
                    <button type="button" className="border border-ink px-2 py-0.5 font-mono text-xs disabled:opacity-40" disabled={!ready || run.state === "running" || (busy !== "" && busy !== "all")} onClick={() => void runOne(r.id)}>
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
                {run.state === "fail" ? <p className="text-sm text-red-700">✗ {run.error ?? run.result?.detail}</p> : null}
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted">
          Main topic {TOPIC_ID}. Receipts for setup and payments: topic {ONBOARD_TOPIC_ID}. Desk test keys play the second signer, worker or
          challenger where a service needs two parties; each result says so.
        </p>
      </section>
    </main>
  );
}
