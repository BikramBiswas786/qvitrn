import { useCallback, useEffect, useState } from "react";
import { EvidenceLinks } from "@/components/qvitrn/evidence";
import { FAUCET_ID, GATE_ID, ONBOARD_CREDIT, ONBOARD_HBAR, ONBOARD_QVUSD, ONBOARD_TOPIC_ID } from "@/lib/qvitrn/onboard-core.mjs";
import { gateStatus, onboardBrowser, type GateStatus } from "@/lib/qvitrn/onboard-browser";
import { RECIPES, type Evidence, type RecipeResult } from "@/lib/qvitrn/recipes";
import { runRecipe } from "@/lib/qvitrn/recipe-runner";
import {
  metaMaskInstalled,
  readAccount,
  readLastEvm,
  SERVICE_PRICE_QVUSD,
  silentReconnect,
  tryBrowserWallet,
  tryMetaMask,
  tryNewBrowserWallet,
  trySelectBrowserWallet,
  forgetWallet,
  savedBrowserWallets,
  writeAccount,
  writeLastEvm,
} from "@/lib/qvitrn/wallet";

const HS = "https://hashscan.io/testnet";
export const METAMASK_INSTALL = "https://metamask.io/download/";

/** The connected wallet, its Hedera account and its gate credit. Remembers the wallet on reload. */
export function useUserWallet() {
  const [evm, setEvm] = useState("");
  const [hasMetaMask, setHasMetaMask] = useState<boolean | null>(null);
  const [status, setStatus] = useState<GateStatus | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [saved, setSaved] = useState<string[]>([]);
  const [setupEvidence, setSetupEvidence] = useState<Evidence[]>([]);

  const refresh = useCallback(async (address?: string) => {
    const a = (address ?? "").toLowerCase();
    if (!a) return null;
    try {
      const st = await gateStatus(a);
      if (st.status) {
        setStatus(st.status);
        if (st.status.accountId) writeAccount(st.status.accountId);
        return st.status;
      }
    } catch {
      setNote("The mirror did not answer. Press Refresh in a moment.");
    }
    return null;
  }, []);

  useEffect(() => {
    void metaMaskInstalled().then(setHasMetaMask);
    setSaved(savedBrowserWallets());
    // Reconnect silently (no popup) to the wallet used last time.
    let stop = false;
    void silentReconnect().then(async (a) => {
      if (!a) return;
      setEvm(a);
      // A wallet set up before should come back ready. If the first read fails or lags, keep
      // reading for a short while instead of leaving the Run buttons disabled.
      for (let i = 0; i < 8 && !stop; i++) {
        const st = await refresh(a);
        if (st && (st.onboarded && st.accountId)) break;
        if (st && !st.onboarded && !readAccount()) break;
        await new Promise((res) => setTimeout(res, 2500));
      }
    });
    return () => {
      stop = true;
    };
  }, [refresh]);

  async function connect(kind: "metamask" | "browser" | "new-browser") {
    setBusy("connect");
    setNote("");
    try {
      if (kind === "metamask" && hasMetaMask === false) {
        setNote("No wallet extension found in this browser. Install one, reload this page, or use the built-in wallet.");
        return;
      }
      const address = kind === "new-browser" ? await tryNewBrowserWallet() : kind === "browser" ? await tryBrowserWallet() : await tryMetaMask(true);
      if (!address) {
        setNote(kind === "metamask" ? "The wallet extension did not return an account. Unlock it and approve the connection, or use the built-in wallet." : "The built-in wallet did not start.");
        return;
      }
      const a = address.toLowerCase();
      setEvm(a);
      writeLastEvm(a);
      setSaved(savedBrowserWallets());
      await refresh(a);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "The wallet did not connect.");
    } finally {
      setBusy("");
    }
  }

  async function useSaved(address: string) {
    setBusy("connect");
    setNote("");
    try {
      const next = await trySelectBrowserWallet(address);
      if (!next) {
        setNote("That built-in wallet is not in this browser anymore.");
        return;
      }
      const a = next.toLowerCase();
      setEvm(a);
      writeLastEvm(a);
      setSaved(savedBrowserWallets());
      await refresh(a);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Could not switch wallet.");
    } finally {
      setBusy("");
    }
  }

  async function setup() {
    setBusy("setup");
    try {
      const r = await onboardBrowser(evm, setNote);
      setNote(r.detail);
      if (r.status) setStatus(r.status);
      if (r.status?.accountId) writeAccount(r.status.accountId);
      const ev: Evidence[] = [];
      if (r.fundTx) ev.push(r.fundSource === "faucet" ? { label: "Starter HBAR + QVUSD paid by PQFaucet", tx: r.fundTx, contract: r.faucet || FAUCET_ID } : { label: "HBAR + QVUSD sent", tx: r.fundTx });
      if (r.bindTx) ev.push({ label: "Key bound + credit (PQSpendGate)", tx: r.bindTx, contract: GATE_ID });
      if (r.sequence) ev.push({ label: "Setup receipt", sequence: r.sequence, topic: ONBOARD_TOPIC_ID });
      setSetupEvidence(ev);
      if (r.ok) {
        // Show the account number as soon as the mirror has it, without a manual refresh.
        for (let i = 0; i < 10; i++) {
          const st = await refresh(evm);
          if (st?.accountId) {
            setNote((n) => n.replace("(the mirror is catching up)", st.accountId));
            break;
          }
          await new Promise((res) => setTimeout(res, 3000));
        }
      }
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Setup stopped.");
    } finally {
      setBusy("");
    }
  }

  function disconnect() {
    forgetWallet();
    setEvm("");
    setStatus(null);
    setSetupEvidence([]);
    setNote("Disconnected. The built-in wallets stay in this browser. Use the same one again, switch to another saved one, or press Create a built-in wallet.");
  }

  const ready = Boolean(status?.onboarded && status.accountId);
  return { evm, hasMetaMask, status, note, setNote, busy, setBusy, setupEvidence, connect, setup, disconnect, useSaved, saved, refresh: () => refresh(evm), ready };
}

type FaucetView = {
  contractId: string;
  hbar: number;
  qvusd: number;
  paused: boolean | null;
  totalClaims: number | null;
  claimsToday: number | null;
  claimsPerDay: number | null;
  runwayClaims: number | null;
  source: string;
};

/** Live, read-only view of the PQFaucet contract that pays every new wallet's starter funds. */
export function FaucetPanel() {
  const [f, setF] = useState<FaucetView | null>(null);
  const [guardians, setGuardians] = useState<{ accountId: string; role: string }[]>([]);
  useEffect(() => {
    void fetch("/api/onboard?faucet=1", { cache: "no-store" })
      .then((r) => r.json())
      .then((b: { faucetStatus?: FaucetView; faucet?: { guardians?: { accountId: string; role: string }[] } }) => {
        if (b.faucetStatus) setF(b.faucetStatus);
        setGuardians(b.faucet?.guardians ?? []);
      })
      .catch(() => undefined);
  }, []);
  return (
    <div className="mt-3 border border-line p-3 font-mono text-xs" data-testid="faucet-panel">
      Starter funds come from the{" "}
      <a className="underline" href={`${HS}/contract/${FAUCET_ID}`} target="_blank" rel="noreferrer">
        PQFaucet contract {FAUCET_ID}
      </a>
      , not from the operator's own account. One claim per wallet, enforced on chain.
      {f ? (
        <>
          {" "}Holds {f.hbar.toFixed(1)} ℏ and {f.qvusd.toLocaleString("en-US")} QVUSD · {f.totalClaims ?? "?"} claims so far · today{" "}
          {f.claimsToday ?? "?"}/{f.claimsPerDay ?? "?"} · runway about {f.runwayClaims ?? "?"} more set-ups{f.paused ? " · PAUSED by a guardian" : ""}.
        </>
      ) : null}
      {guardians.length ? <> Guardians (any one can pause; 2 of {guardians.length} to unpause, change or withdraw): {guardians.map((g) => g.accountId).join(", ")}.</> : null}
    </div>
  );
}

/** The connected account id for autofill (updates when a wallet connects on this page). */
export function useConnectedAccount(): string {
  const [id, setId] = useState("");
  useEffect(() => {
    setId(readAccount());
    const on = (e: Event) => setId(String((e as CustomEvent<string>).detail ?? ""));
    window.addEventListener("qvitrn:account", on);
    return () => window.removeEventListener("qvitrn:account", on);
  }, []);
  return id;
}

export function WalletBar({ w }: { w: ReturnType<typeof useUserWallet> }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {w.hasMetaMask === false ? (
          <a className="border border-ink px-3 py-2 font-mono text-sm underline" href={METAMASK_INSTALL} target="_blank" rel="noreferrer">
            No wallet extension found: install one
          </a>
        ) : (
          <button type="button" className="border border-ink px-3 py-2 font-mono text-sm disabled:opacity-40" disabled={w.busy !== ""} onClick={() => void w.connect("metamask")}>
            {w.evm && w.status ? "Switch wallet account" : "Connect a browser wallet"}
          </button>
        )}
        <button type="button" className="border border-ink px-3 py-2 font-mono text-sm disabled:opacity-40" disabled={w.busy !== ""} data-testid="wallet-browser" onClick={() => void w.connect("browser")}>
          Use the built-in wallet
        </button>
        <button type="button" className="border border-ink px-3 py-2 font-mono text-sm disabled:opacity-40" disabled={w.busy !== ""} data-testid="wallet-browser-new" onClick={() => void w.connect("new-browser")}>
          Create a built-in wallet
        </button>
        {w.evm ? (
          <button type="button" className="border border-line px-3 py-2 font-mono text-sm" data-testid="wallet-disconnect" onClick={() => w.disconnect()}>
            Disconnect
          </button>
        ) : null}
        {w.evm && !w.ready ? (
          <button type="button" className="border border-ink bg-ink px-3 py-2 font-mono text-sm text-paper disabled:opacity-40" disabled={w.busy !== ""} onClick={() => void w.setup()}>
            {w.busy === "setup" ? "Setting up…" : "Set up this wallet (free)"}
          </button>
        ) : null}
      </div>
      {w.saved.length ? (
        <div className="flex flex-wrap gap-2" data-testid="wallet-saved">
          {w.saved.map((address) => (
            <button
              key={address}
              type="button"
              className="border border-line px-2 py-1 font-mono text-xs disabled:opacity-40"
              disabled={w.busy !== "" || address === w.evm}
              data-testid="wallet-switch"
              data-address={address}
              onClick={() => void w.useSaved(address)}
            >
              {address === w.evm ? "Connected" : "Switch to"} {address.slice(0, 8)}…
            </button>
          ))}
        </div>
      ) : null}
      {w.evm ? (
        <p className="font-mono text-xs" data-testid="wallet-line">
          Wallet {w.evm}
          {w.status?.accountId ? (
            <>
              {" "}· account{" "}
              <a className="underline" href={`${HS}/account/${w.status.accountId}`} target="_blank" rel="noreferrer">
                {w.status.accountId}
              </a>{" "}
              · {w.status.hbar.toFixed(2)} ℏ · {w.status.qvusd} QVUSD in wallet · {w.status.credit} QVUSD credit
            </>
          ) : (
            ` · not on testnet yet (Set up creates it: ${ONBOARD_HBAR} HBAR, ${ONBOARD_QVUSD} QVUSD, ${ONBOARD_CREDIT} QVUSD credit, free, paid by the PQFaucet contract ${FAUCET_ID})`
          )}{" "}
          {w.ready ? <span> This address already took the faucet. It will not pay again. Need more QVUSD? Use Get QVUSD.</span> : null}{" "}
          <button type="button" className="underline" onClick={() => void w.refresh()}>
            refresh
          </button>
        </p>
      ) : null}
      {w.note ? <p className="text-sm">{w.note}</p> : null}
      <EvidenceLinks items={w.setupEvidence} />
    </div>
  );
}

type Run = { state: "idle" | "running" | "ok" | "fail"; step?: string; result?: RecipeResult; error?: string; refunds?: Evidence[] };

/**
 * "Run it with your wallet": the one-click path for this page's service, for a brand-new
 * wallet with only MetaMask (or the browser wallet). The expert form below stays as it was.
 */
export function QuickRun({ ids, title = "Run it with your wallet" }: { ids: string[]; title?: string }) {
  const w = useUserWallet();
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const recipes = RECIPES.filter((r) => ids.includes(r.id));

  async function run(id: string) {
    const recipe = recipes.find((r) => r.id === id);
    if (!recipe || !w.status?.accountId) return;
    setRuns((p) => ({ ...p, [id]: { state: "running", step: "Starting" } }));
    const out = await runRecipe(recipe, { evm: w.evm, accountId: w.status.accountId }, (step) => setRuns((p) => ({ ...p, [id]: { state: "running", step } })));
    setRuns((p) => ({ ...p, [id]: { state: out.ok ? "ok" : "fail", result: out.result, error: out.error, refunds: out.refunds } }));
    void w.refresh();
  }

  return (
    <section className="mt-6 flex flex-col gap-3 border border-ink p-4" data-quick-run={ids.join(",")}>
      <div>
        <h2 className="font-serif text-2xl">{title}</h2>
        <p className="mt-1 text-sm text-muted">
          Works for a brand-new wallet: connect, press Set up once (free), then Run. Paid runs cost {SERVICE_PRICE_QVUSD} QVUSD of credit, signed with an
          ML-DSA-65 key made and kept in this browser. If a service refuses after payment, the credit is refunded automatically. Testnet only.
        </p>
      </div>
      <WalletBar w={w} />
      <ul className="flex flex-col divide-y divide-line">
        {recipes.map((r) => {
          const s = runs[r.id] ?? { state: "idle" };
          return (
            <li key={r.id} className="flex flex-col gap-1 py-2" data-recipe={r.id} data-state={s.state}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-serif text-lg">
                  {r.name} <span className="font-mono text-xs text-muted">{r.paid ? `${SERVICE_PRICE_QVUSD} QVUSD` : "free"}</span>
                </span>
                <button
                  type="button"
                  className="border border-ink bg-ink px-3 py-1 font-mono text-xs text-paper disabled:opacity-40"
                  disabled={!w.ready || s.state === "running"}
                  onClick={() => void run(r.id)}
                >
                  {s.state === "running" ? "Running…" : s.state === "ok" ? "Run again" : s.state === "fail" ? "Retry" : "Run"}
                </button>
              </div>
              <p className="text-sm text-muted">{r.what}</p>
              {!w.ready ? <p className="font-mono text-xs text-muted">Connect and set up first; the Run button turns on.</p> : null}
              {s.state === "running" ? <p className="font-mono text-xs">… {s.step}</p> : null}
              {s.state === "ok" && s.result ? (
                <>
                  <p className="text-sm">✓ {s.result.detail}</p>
                  <EvidenceLinks items={s.result.evidence} />
                </>
              ) : null}
              {s.state === "fail" ? (
                <>
                  <p className="text-sm text-red-700">✗ {s.error ?? s.result?.detail}</p>
                  <EvidenceLinks items={s.refunds ?? []} />
                </>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

