import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { WalletBar } from "@/components/qvitrn/wallet";
import { toHex, utf8 } from "@/lib/qvitrn/bytes";
import { PASS_CLAIM_AMOUNT, PASS_HONESTY, passMessage, SERVICES, type ServiceGate } from "@/lib/qvitrn/catalog";
import { formatMicroUsd } from "@/lib/qvitrn/royalty";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "@/lib/qvitrn/mldsa";
import { claimWithMetaMask } from "@/lib/qvitrn/wallet";

export const Route = createFileRoute("/start")({ component: StartPage });

type Prepared = {
  ok: boolean;
  detail?: string;
  sigHash?: string;
  calldata?: string;
  contractEvm?: string;
  contractId?: string;
  deployed?: boolean;
};

type PassInfo = {
  deployed?: boolean;
  contractId?: string;
  contractEvm?: string;
  claimsLeft?: number | null;
  classicalDrain?: string;
  replay?: string;
  honesty?: string;
  stress?: { ok: boolean; passed: number; failed: number; checks: { id: string; name: string; ok: boolean; detail: string }[] };
};

const GATE_LABEL: Record<ServiceGate, string> = {
  free: "Free",
  qvusd: "Uses QVUSD",
  "two-keys": "Needs a second signer",
  read: "Read and check",
  wallet: "Your wallet signs",
};

function StartPage() {
  const [account, setAccount] = useState("");
  const [evm, setEvm] = useState("");
  const [keys, setKeys] = useState<{ publicKey: Uint8Array; secretKey: Uint8Array } | null>(null);
  const [signature, setSignature] = useState<Uint8Array | null>(null);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [info, setInfo] = useState<PassInfo | null>(null);
  const [claimNote, setClaimNote] = useState("");
  const [busy, setBusy] = useState("");
  const [gate, setGate] = useState<ServiceGate | "all">("all");

  const message = account && evm ? passMessage(account, evm, PASS_CLAIM_AMOUNT) : "";
  const localOk = useMemo(() => {
    if (!keys || !signature || !message) return false;
    return verifyMlDsa65(signature, utf8(message), keys.publicKey);
  }, [keys, signature, message]);
  const sigHash = signature ? toHex(keccak_256(signature)) : "";

  async function loadInfo(withCheck: boolean) {
    setBusy(withCheck ? "Running the 24 checks" : "Reading the contract");
    try {
      const res = await fetch(withCheck ? "/api/pass?check=1" : "/api/pass");
      setInfo((await res.json()) as PassInfo);
    } catch {
      setClaimNote("The pass route did not answer.");
    } finally {
      setBusy("");
    }
  }

  async function prepare() {
    if (!keys || !signature || !account || !evm) return;
    setBusy("Checking the lattice signature");
    try {
      const res = await fetch("/api/pass", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          accountId: account,
          evm,
          publicKeyHex: toHex(keys.publicKey),
          signatureHex: toHex(signature),
        }),
      });
      const body = (await res.json()) as Prepared;
      setPrepared(body);
      if (!body.ok) setClaimNote(body.detail ?? "The signature was refused.");
    } catch {
      setClaimNote("The pass route did not answer.");
    } finally {
      setBusy("");
    }
  }

  async function claim() {
    if (!prepared?.ok || !prepared.contractEvm || !prepared.sigHash) {
      setClaimNote("Check the lattice signature first.");
      return;
    }
    setBusy("Waiting for the wallet");
    try {
      const sent = await claimWithMetaMask(prepared.contractEvm, prepared.sigHash);
      setClaimNote(sent.hash ? `Submitted ${sent.hash}. ${sent.detail}` : sent.detail);
    } catch {
      setClaimNote("The wallet did not send the claim.");
    } finally {
      setBusy("");
    }
  }

  const visible = SERVICES.filter((item) => gate === "all" || item.gate === gate);

  useEffect(() => {
    void loadInfo(false);
  }, []);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Start</p>
        <h1 className="mt-2 font-serif text-4xl">Four steps. Then pick a service.</h1>
        <p className="mt-4 text-lg leading-relaxed">
          You do not need the sidebar yet. Connect the account that should receive the token. Cut a lattice key in
          this browser. Claim 10,000 QVUSD, which is ${formatMicroUsd(PASS_CLAIM_AMOUNT)}. Open one service.
        </p>
        <p className="mt-4 text-base leading-relaxed text-muted">{PASS_HONESTY}</p>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-2xl">1. Connect</h2>
        <WalletBar
          onAccount={(id) => {
            setAccount(id);
            setSignature(null);
            setPrepared(null);
          }}
        />
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-mono text-xs tracking-widest text-muted uppercase">EVM address of that account</span>
          <input
            className="min-h-11 border border-line bg-paper px-3 font-mono text-sm"
            value={evm}
            placeholder="0x…"
            onChange={(event) => {
              setEvm(event.target.value.trim());
              setSignature(null);
              setPrepared(null);
            }}
          />
        </label>
        <p className="text-sm text-muted">
          MetaMask shows this address. The claim pays that address, not a different one typed above it.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-2xl">2. Sign with a lattice key</h2>
        <p className="text-sm leading-relaxed text-muted">
          The secret key stays in this tab. Reloading the page deletes it. The server receives the public key and the
          signature only.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            className="min-h-11 border border-ink bg-paper px-4 font-mono text-sm"
            onClick={() => {
              setKeys(generateMlDsa65());
              setSignature(null);
              setPrepared(null);
            }}
          >
            {keys ? "Cut a new key" : "Cut a key"}
          </button>
          <button
            type="button"
            className="min-h-11 border border-ink bg-ink px-4 font-mono text-sm text-paper disabled:opacity-40"
            disabled={!keys || !message}
            onClick={() => {
              if (!keys) return;
              setSignature(signMlDsa65(utf8(message), keys.secretKey));
              setPrepared(null);
            }}
          >
            Sign the claim
          </button>
        </div>
        <p className="font-mono text-xs text-muted">
          {localOk ? `Signature checks in the browser. Hash ${sigHash.slice(0, 16)}…` : "Not signed yet."}
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-2xl">3. Claim from the contract</h2>
        <p className="text-sm leading-relaxed text-muted">
          The contract has no withdraw. Your wallet sends one transaction. If this account already claimed, the
          network reverts. Associate token 0.0.11345194 first if the wallet has never held it. Unlimited automatic
          association also works.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            className="min-h-11 border border-ink bg-paper px-4 font-mono text-sm disabled:opacity-40"
            disabled={!localOk || busy !== ""}
            onClick={() => void prepare()}
          >
            Check signature
          </button>
          <button
            type="button"
            className="min-h-11 border border-ink bg-ink px-4 font-mono text-sm text-paper disabled:opacity-40"
            disabled={!prepared?.ok || !prepared.deployed || busy !== ""}
            onClick={() => void claim()}
          >
            {busy === "Waiting for the wallet" ? "Waiting" : "Claim with MetaMask"}
          </button>
          <button
            type="button"
            className="min-h-11 border border-line px-4 font-mono text-sm"
            onClick={() => void loadInfo(false)}
          >
            Read the contract
          </button>
        </div>
        {prepared?.detail ? <p className="text-sm">{prepared.detail}</p> : null}
        {claimNote ? <p className="text-sm">{claimNote}</p> : null}
        {info?.contractId ? (
          <p className="font-mono text-xs leading-relaxed">
            Contract{" "}
            <a className="underline" href={`https://hashscan.io/testnet/contract/${info.contractId}`}>
              {info.contractId}
            </a>
            {typeof info.claimsLeft === "number" ? ` · about ${info.claimsLeft} claims left` : ""}
            {info.classicalDrain ? ` · operator pull ${info.classicalDrain}` : ""}
            {info.replay ? ` · second claim ${info.replay}` : ""}
          </p>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-2xl">4. Pick one of the 24</h2>
        <div className="flex flex-wrap gap-2">
          {(["all", "free", "qvusd", "wallet", "read", "two-keys"] as const).map((item) => (
            <button
              key={item}
              type="button"
              className={`min-h-11 border px-3 font-mono text-xs ${gate === item ? "border-ink bg-ink text-paper" : "border-line bg-paper"}`}
              onClick={() => setGate(item)}
            >
              {item === "all" ? "All 24" : GATE_LABEL[item]}
            </button>
          ))}
        </div>
        <ul className="flex flex-col gap-3">
          {visible.map((item) => (
            <li key={item.id} className="border border-line bg-paper px-3 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-serif text-2xl">{item.name}</h3>
                <span className="font-mono text-xs">{item.cost}</span>
              </div>
              <p className="mt-2 text-sm leading-relaxed">{item.youDo}</p>
              <p className="mt-2 font-mono text-xs text-muted">{GATE_LABEL[item.gate]}</p>
              <a href={item.href} className="mt-2 inline-block min-h-11 font-mono text-sm underline">
                Open
              </a>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="min-h-11 self-start border border-ink px-4 font-mono text-sm"
          disabled={busy !== ""}
          onClick={() => void loadInfo(true)}
        >
          {busy === "Running the 24 checks" ? "Running" : "Run the 24 checks"}
        </button>
        {info?.stress ? (
          <div className="border border-line bg-paper p-3">
            <p className="font-mono text-sm">
              {info.stress.passed} passed, {info.stress.failed} failed.
            </p>
            <ul className="mt-3 flex flex-col gap-2">
              {info.stress.checks.map((item) => (
                <li key={item.id} className="text-sm leading-relaxed">
                  <span className="font-mono text-xs">{item.ok ? "ok" : "no"}</span> {item.name}. {item.detail}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </main>
  );
}
