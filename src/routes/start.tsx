import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { WalletBar } from "@/components/qvitrn/wallet";
import { toHex, utf8 } from "@/lib/qvitrn/bytes";
import { PASS_CLAIM_AMOUNT, PASS_HONESTY, passMessage, SERVICES, type ServiceGate } from "@/lib/qvitrn/catalog";
import { OPERATOR_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { sha384Text } from "@/lib/qvitrn/hash";
import { canonicalJobJson, JOB_SCHEMA, type Job } from "@/lib/qvitrn/job";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "@/lib/qvitrn/mldsa";
import { transferAuthorizationMessage } from "@/lib/qvitrn/payer";
import { formatMicroUsd } from "@/lib/qvitrn/royalty";
import { claimWithMetaMask, payServiceWithMetaMask, SERVICE_PRICE_QVUSD, signPayment } from "@/lib/qvitrn/wallet";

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
  claimed?: boolean | null;
  classicalDrain?: string;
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

function freshNonce(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

function hashscanTx(id: string): string {
  const [account, rest] = id.split("@");
  if (!rest) return `https://hashscan.io/testnet/transaction/${id}`;
  const [secs, nanos] = rest.split(".");
  return `https://hashscan.io/testnet/transaction/${account}-${secs}-${nanos}`;
}

function StartPage() {
  const [account, setAccount] = useState("");
  const [evm, setEvm] = useState("");
  const [qvusd, setQvusd] = useState("");
  const [claimed, setClaimed] = useState<boolean | null>(null);
  const [keys, setKeys] = useState<{ publicKey: Uint8Array; secretKey: Uint8Array } | null>(null);
  const [signature, setSignature] = useState<Uint8Array | null>(null);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [info, setInfo] = useState<PassInfo | null>(null);
  const [claimNote, setClaimNote] = useState("");
  const [stampText, setStampText] = useState("First stamp from this account.");
  const [stampNote, setStampNote] = useState("");
  const [busy, setBusy] = useState("");
  const [gate, setGate] = useState<ServiceGate | "all">("all");

  const message = account && evm ? passMessage(account, evm, PASS_CLAIM_AMOUNT) : "";
  const localOk = useMemo(() => {
    if (!keys || !signature || !message) return false;
    return verifyMlDsa65(signature, utf8(message), keys.publicKey);
  }, [keys, signature, message]);
  const sigHash = signature ? toHex(keccak_256(signature)) : "";
  const holdsEnough = Number(qvusd) >= PASS_CLAIM_AMOUNT;

  async function loadInfo(withCheck: boolean) {
    setBusy(withCheck ? "Running the 24 checks" : "Reading the contract");
    try {
      const query = evm ? `?evm=${encodeURIComponent(evm)}${withCheck ? "&check=1" : ""}` : withCheck ? "?check=1" : "";
      const res = await fetch(`/api/pass${query}`);
      const body = (await res.json()) as PassInfo;
      setInfo(body);
      if (typeof body.claimed === "boolean") setClaimed(body.claimed);
    } catch {
      setClaimNote("The pass route did not answer.");
    } finally {
      setBusy("");
    }
  }

  async function prepareClaim(nextKeys: { publicKey: Uint8Array; secretKey: Uint8Array }, nextSignature: Uint8Array) {
    const res = await fetch("/api/pass", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        accountId: account,
        evm,
        publicKeyHex: toHex(nextKeys.publicKey),
        signatureHex: toHex(nextSignature),
      }),
    });
    const body = (await res.json()) as Prepared;
    setPrepared(body);
    return body;
  }

  async function getTokens() {
    if (!account || !evm) {
      setClaimNote("Connect the account first. The address fills in from the mirror. Sign stays off until it does.");
      return;
    }
    if (claimed) {
      setClaimNote("This address already claimed. A second claim reverts. Pay 1 QVUSD and open a service.");
      return;
    }
    const nextKeys = keys ?? generateMlDsa65();
    const nextSignature = signMlDsa65(utf8(message), nextKeys.secretKey);
    setKeys(nextKeys);
    setSignature(nextSignature);
    setBusy("Checking the lattice signature");
    try {
      const body = await prepareClaim(nextKeys, nextSignature);
      if (!body.ok || !body.contractEvm || !body.sigHash) {
        setClaimNote(body.detail ?? "The signature was refused.");
        return;
      }
      setBusy("Waiting for the wallet");
      const sent = await claimWithMetaMask(body.contractEvm, body.sigHash);
      setClaimNote(sent.hash ? `Submitted ${sent.hash}. ${sent.detail}` : sent.detail);
    } catch {
      setClaimNote("The wallet did not send the claim.");
    } finally {
      setBusy("");
    }
  }

  async function payAndOpen(href?: string) {
    if (!evm) {
      setClaimNote("Connect the account first.");
      return;
    }
    if (!holdsEnough && !claimed) {
      setClaimNote(`This account holds ${qvusd || "0"} QVUSD. Claim ${PASS_CLAIM_AMOUNT} first. A service price is ${SERVICE_PRICE_QVUSD}.`);
      return;
    }
    setBusy("Waiting for the wallet");
    try {
      const sent = await payServiceWithMetaMask(evm);
      setClaimNote(sent.hash ? `${sent.detail} ${sent.hash}` : sent.detail);
      if (sent.ok && href) window.location.assign(href);
    } catch {
      setClaimNote("The wallet did not send the 1 QVUSD payment.");
    } finally {
      setBusy("");
    }
  }

  async function stampNow() {
    if (!account || !evm) {
      setStampNote("Connect the account first.");
      return;
    }
    const nextKeys = keys ?? generateMlDsa65();
    setKeys(nextKeys);
    const digest = sha384Text(stampText);
    const nonce = freshNonce();
    const job: Job = {
      schema: JOB_SCHEMA,
      tool: "document_stamp",
      payeeAccountId: account,
      computeUnits: 1,
      rateMicroUsd: 10_000,
      purpose: "User stamp",
      nonce,
      payloadSha384: digest,
    };
    const jobSignature = signMlDsa65(utf8(canonicalJobJson(job)), nextKeys.secretKey);
    setBusy("Waiting for the wallet");
    try {
      const paid = await payServiceWithMetaMask(evm);
      if (!paid.ok) {
        setStampNote(paid.detail);
        return;
      }
      const payer = await signPayment(transferAuthorizationMessage(account, job.computeUnits * job.rateMicroUsd, nonce));
      if (!payer) {
        setStampNote(`The 1 QVUSD payment was sent${paid.hash ? ` (${paid.hash})` : ""}, but MetaMask did not sign the stamp.`);
        return;
      }
      const res = await fetch("/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "submit_job",
            arguments: {
              job,
              publicKeyHex: toHex(nextKeys.publicKey),
              signatureHex: toHex(jobSignature),
              payerSignatureHex: payer,
            },
          },
        }),
      });
      const body = (await res.json()) as { result?: { isError?: boolean; content?: { text?: string }[] } };
      const text = body.result?.content?.[0]?.text ?? "The stamp route did not answer.";
      if (body.result?.isError) {
        setStampNote(text);
        return;
      }
      let sequence = "";
      let transactionId = "";
      try {
        const parsed = JSON.parse(text) as { sequence?: string; transactionId?: string };
        sequence = parsed.sequence ?? "";
        transactionId = parsed.transactionId ?? "";
      } catch {
        sequence = "";
      }
      setStampNote(
        sequence
          ? `Stamped. Sequence ${sequence} on topic ${TOPIC_ID}. Payment ${paid.hash}.${transactionId ? ` ${hashscanTx(transactionId)}` : ""} The route does not mint.`
          : text,
      );
    } catch {
      setStampNote("The stamp did not finish.");
    } finally {
      setBusy("");
    }
  }

  const visible = SERVICES.filter((item) => gate === "all" || item.gate === gate);

  useEffect(() => {
    void loadInfo(false);
  }, [evm]);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Start</p>
        <h1 className="mt-2 font-serif text-4xl">Connect. Take tokens once. Open a service.</h1>
        <p className="mt-4 text-lg leading-relaxed">
          The address fills in from the mirror. You do not type it. A claim is once per address and adds{" "}
          {PASS_CLAIM_AMOUNT} QVUSD. After that, each paid service moves {SERVICE_PRICE_QVUSD} QVUSD to {OPERATOR_ID}.
          The lattice key stays in this tab.
        </p>
        <p className="mt-4 text-base leading-relaxed text-muted">{PASS_HONESTY}</p>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-2xl">1. Connect</h2>
        <WalletBar
          onAccount={() => {
            setSignature(null);
            setPrepared(null);
          }}
          onWallet={(wallet) => {
            setAccount(wallet.id);
            setEvm(wallet.evm);
            setQvusd(wallet.qvusd);
            setSignature(null);
            setPrepared(null);
          }}
        />
        <p className="font-mono text-sm">
          {account ? `${account}` : "No account yet"}
          {evm ? ` · ${evm}` : " · waiting for the mirror address"}
          {qvusd ? ` · ${qvusd} QVUSD` : ""}
          {claimed === true ? " · already claimed" : claimed === false ? " · not claimed yet" : ""}
        </p>
        <p className="text-sm text-muted">
          {holdsEnough
            ? "This balance can pay for services. Do not claim again if the line says already claimed."
            : `A paid service needs tokens. Claim adds ${PASS_CLAIM_AMOUNT}. You hold ${qvusd || "0"}.`}
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-2xl">2. Take the starter tokens, once</h2>
        <p className="text-sm leading-relaxed text-muted">
          One button cuts an ML-DSA-65 key in this tab and signs the claim line. The desk server verifies that
          signature off-chain, checks the per-IP and daily limits, and only then hands back the claim data for
          MetaMask. The contract does not verify ML-DSA on-chain. It stores only a hash and accepts any non-zero
          value, so the lattice check is a desk gate, not a chain rule. The secret stays in this tab and reloading
          deletes it. If this address already claimed, the button will not send another transaction.
        </p>
        <button
          type="button"
          className="min-h-11 self-start border border-ink bg-ink px-4 font-mono text-sm text-paper disabled:opacity-40"
          disabled={!account || !evm || claimed === true || busy !== ""}
          onClick={() => void getTokens()}
        >
          {claimed ? "Already claimed" : busy === "Waiting for the wallet" ? "Waiting" : `Get ${PASS_CLAIM_AMOUNT} QVUSD`}
        </button>
        {localOk ? <p className="font-mono text-xs text-muted">Signature checks in this tab. Hash {sigHash.slice(0, 16)}… The server checks it again. The contract does not.</p> : null}
        {prepared?.detail ? <p className="text-sm">{prepared.detail}</p> : null}
        {claimNote ? <p className="text-sm">{claimNote}</p> : null}
        {info?.contractId ? (
          <p className="font-mono text-xs leading-relaxed">
            Contract{" "}
            <a className="underline" href={`https://hashscan.io/testnet/contract/${info.contractId}`}>
              {info.contractId}
            </a>
            {typeof info.claimsLeft === "number" ? ` · about ${info.claimsLeft} claims left` : ""}
            {info.classicalDrain ? " · an operator pull of the contract balance already returned INVALID_SIGNATURE" : ""}
          </p>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-2xl">3. Stamp, and pay 1 QVUSD</h2>
        <p className="text-sm leading-relaxed text-muted">
          MetaMask sends {SERVICE_PRICE_QVUSD} QVUSD, then signs the payment line. The desk anchors a SHA-384 of the
          text on topic {TOPIC_ID}. The stamp route does not mint. The quote on the seal is{" "}
          {formatMicroUsd(10_000)}. The token that moves is {SERVICE_PRICE_QVUSD} QVUSD.
        </p>
        <textarea
          className="min-h-28 border border-line bg-paper px-3 py-2 text-sm"
          value={stampText}
          onChange={(event) => setStampText(event.target.value)}
        />
        <button
          type="button"
          className="min-h-11 self-start border border-ink bg-ink px-4 font-mono text-sm text-paper disabled:opacity-40"
          disabled={!account || !evm || busy !== ""}
          onClick={() => void stampNow()}
        >
          {busy === "Waiting for the wallet" ? "Waiting" : "Pay 1 and stamp"}
        </button>
        {stampNote ? <p className="text-sm">{stampNote}</p> : null}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-2xl">4. The other services</h2>
        <p className="text-sm leading-relaxed text-muted">
          A paid card moves {SERVICE_PRICE_QVUSD} QVUSD, then opens that page. A free card opens immediately. A card
          that needs a second signer still needs someone else. This page cannot invent that signature.
        </p>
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
              {item.gate === "qvusd" || item.gate === "wallet" ? (
                <button
                  type="button"
                  className="mt-2 min-h-11 font-mono text-sm underline disabled:opacity-40"
                  disabled={busy !== ""}
                  onClick={() => void payAndOpen(item.href)}
                >
                  Pay {SERVICE_PRICE_QVUSD} and open
                </button>
              ) : (
                <a href={item.href} className="mt-2 inline-block min-h-11 font-mono text-sm underline">
                  Open
                </a>
              )}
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
