import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useMemo, useState, useEffect } from "react";
import { generateMlDsa65, signMlDsa65 } from "@/lib/qvitrn/mldsa";
import { toHex } from "@/lib/qvitrn/bytes";
import {
  policyIdOf,
  releaseCanonical,
  releaseMessageBytes,
  type TescrowParty,
  type TescrowPolicy,
} from "@/lib/qvitrn/tescrow";
import { TOKEN_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { QuickRun, useConnectedAccount } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/tescrow")({ component: function MidnightGated() {
    return <MidnightRoute kind="tescrow"><TescrowPage /></MidnightRoute>;
  } });

type PartyLocal = TescrowParty & { secretKey?: Uint8Array };

type ApiErr = { ok: false; detail: string };

function TescrowPage() {
  const [parties, setParties] = useState<PartyLocal[]>([]);
  const [k, setK] = useState(2);
  const [cageId, setCageId] = useState("");
  const [beneficiary, setBeneficiary] = useState("0.0.11360721");
  const [amount, setAmount] = useState(1);
  const [nonce, setNonce] = useState("demo0001");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(
    "Threshold post-quantum escrow MVP: N parties register ML-DSA-65 public keys; a release needs k independent signatures over q-vitrn/tescrow@1. This is multi-signature aggregation, not a true lattice threshold scheme. Classical QVUSD sits in a 2-of-2 ECDSA cage opened out-of-band; ScheduleCreate runs only after the PQ quorum verifies.",
  );
  const [receipt, setReceipt] = useState<string | null>(null);
  const connected = useConnectedAccount();
  useEffect(() => {
    // Autofill from the connected wallet (Quick run above or /start).
    if (connected) {
      setBeneficiary(connected);
    }
  }, [connected]);
  useEffect(() => {
    // The shared test cage (0.0.11357853); a fresh user does not need to know it.
    setCageId((prev) => prev || "0.0.11357853");
  }, []);

  const policy: TescrowPolicy | null = useMemo(() => {
    if (parties.length < 2) return null;
    return {
      v: "q-vitrn/tescrow-policy@1",
      k,
      m: parties.length,
      parties: parties.map(({ id, pkHex }) => ({ id, pkHex })),
      tokenId: TOKEN_ID,
    };
  }, [parties, k]);

  const policyId = policy ? policyIdOf(policy) : "";

  function mintParties() {
    const next: PartyLocal[] = ["alice", "bob", "carol"].map((id) => {
      const keys = generateMlDsa65();
      return { id, pkHex: toHex(keys.publicKey), secretKey: keys.secretKey };
    });
    setParties(next);
    setK(2);
    setNote("Minted 3 browser ML-DSA-65 keys (alice, bob, carol). Secret keys stay in this tab only.");
    setReceipt(null);
  }

  async function register() {
    if (!policy) return;
    setBusy(true);
    setReceipt(null);
    try {
      const res = await fetch("/api/tescrow", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "register", k: policy.k, parties: policy.parties }),
      });
      const body = (await res.json()) as { ok: true; policyId: string; honesty: string } | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setNote(`Registered policy ${body.policyId}. ${body.honesty}`);
    } catch {
      setNote("The register route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  async function release() {
    if (!policy) return;
    setBusy(true);
    setReceipt(null);
    try {
      const release = {
        v: "q-vitrn/tescrow@1" as const,
        policyId,
        cageId,
        beneficiary,
        amount,
        tokenId: TOKEN_ID,
        nonce,
      };
      const message = releaseMessageBytes(release);
      const approvals = parties.slice(0, k).map((p) => {
        if (!p.secretKey) throw new Error("Missing secret key in this tab.");
        return { partyId: p.id, signatureHex: toHex(signMlDsa65(message, p.secretKey)) };
      });
      const res = await fetch("/api/tescrow", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "release",
          policy,
          cageId,
          beneficiary,
          amount,
          nonce,
          approvals,
          schedule: Boolean(cageId),
        }),
      });
      const body = (await res.json()) as
        | {
            ok: true;
            approvalsHash: string;
            topicSequence: string | null;
            scheduleId: string | null;
            scheduleTx: string | null;
            topicTx: string | null;
            honesty: string;
            detail: string;
          }
        | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setNote(`${body.detail} ${body.honesty}`);
      setReceipt(
        [
          `approvalsHash ${body.approvalsHash}`,
          body.topicSequence ? `topic seq ${body.topicSequence}` : null,
          body.topicTx ? `topicTx ${body.topicTx}` : null,
          body.scheduleId ? `schedule ${body.scheduleId}` : null,
          body.scheduleTx ? `scheduleTx ${body.scheduleTx}` : null,
          `canonical:\n${releaseCanonical(release)}`,
        ]
          .filter(Boolean)
          .join("\n"),
      );
    } catch (err) {
      setNote(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-16">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Innovation</p>
        <h1 className="mt-2 font-serif text-4xl">Threshold PQ escrow</h1>
        <QuickRun ids={["tescrow"]} />
        <p className="mt-3 text-sm leading-6">
          N-of-M ML-DSA-65 approvals over a versioned release message, then a classical Hedera schedule. Honest label:
          multi-signature aggregation — not a lattice threshold signature. Topic {TOPIC_ID}. See{" "}
          <Link to="/stages" className="underline">
            stages
          </Link>{" "}
          and docs/qvitrn/THRESHOLD-ESCROW.md.
        </p>
      </header>

      <section className="flex flex-col gap-3 border border-line p-4">
        <button
          type="button"
          className="min-h-11 border border-ink bg-ink px-4 font-mono text-sm text-paper disabled:opacity-50"
          onClick={mintParties}
          disabled={busy}
        >
          Mint 3 ML-DSA parties (2-of-3)
        </button>
        <button
          type="button"
          className="min-h-11 border border-ink px-4 font-mono text-sm disabled:opacity-50"
          onClick={register}
          disabled={busy || !policy}
        >
          Register policy
        </button>
        {policyId ? <p className="font-mono text-xs break-all">policyId {policyId}</p> : null}
        <label className="font-mono text-xs">
          Cage id (classical 2-of-2, opened out-of-band)
          <input
            className="mt-1 w-full border border-line px-3 py-2 font-mono text-sm"
            value={cageId}
            onChange={(e) => setCageId(e.target.value.trim())}
            placeholder="0.0.…"
          />
        </label>
        <label className="font-mono text-xs">
          Beneficiary
          <input
            className="mt-1 w-full border border-line px-3 py-2 font-mono text-sm"
            value={beneficiary}
            onChange={(e) => setBeneficiary(e.target.value.trim())}
          />
        </label>
        <label className="font-mono text-xs">
          Amount (QVUSD)
          <input
            type="number"
            min={1}
            max={2}
            className="mt-1 w-full border border-line px-3 py-2 font-mono text-sm"
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
          />
        </label>
        <label className="font-mono text-xs">
          Nonce
          <input
            className="mt-1 w-full border border-line px-3 py-2 font-mono text-sm"
            value={nonce}
            onChange={(e) => setNonce(e.target.value.trim())}
          />
        </label>
        <button
          type="button"
          className="min-h-11 border border-ink bg-ink px-4 font-mono text-sm text-paper disabled:opacity-50"
          onClick={release}
          disabled={busy || !policy}
        >
          Sign k approvals + release{cageId ? " (schedule)" : " (verify only)"}
        </button>
      </section>

      <p className="text-sm leading-6 whitespace-pre-wrap">{note}</p>
      {receipt ? <pre className="overflow-x-auto border border-line bg-paper p-3 font-mono text-xs whitespace-pre-wrap">{receipt}</pre> : null}
    </main>
  );
}
