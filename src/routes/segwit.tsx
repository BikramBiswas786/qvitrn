import { createFileRoute } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useState, useEffect } from "react";
import { TOPIC_ID } from "@/lib/qvitrn/constants";
import { SEGWIT_HONESTY, SEGWIT_LIMITS, segwitAuthMessage, messageSha384 } from "@/lib/qvitrn/segwit";
import { generateMlDsa65, signMlDsa65 } from "@/lib/qvitrn/mldsa";
import { toHex } from "@/lib/qvitrn/bytes";
import { QuickRun, useConnectedAccount } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/segwit")({ component: function MidnightGated() {
    return <MidnightRoute kind="segwit"><SegwitPage /></MidnightRoute>;
  } });

function SegwitPage() {
  const [message, setMessage] = useState("Witness for a lattice signature that does not fit in one topic message.");
  const [accountId, setAccountId] = useState("");
  const [pk, setPk] = useState("");
  const [sig, setSig] = useState("");
  const [ecdsa, setEcdsa] = useState("");
  const [nonce, setNonce] = useState("");
  const [authLine, setAuthLine] = useState("");
  const [busy, setBusy] = useState(false);
  const [fileId, setFileId] = useState("0.0.11370755");
  const [receipt, setReceipt] = useState("");
  const connected = useConnectedAccount();
  useEffect(() => {
    // Autofill from the connected wallet (Quick run above or /start).
    if (connected) {
      setAccountId(connected);
    }
  }, [connected]);

  function cutLattice() {
    const keys = generateMlDsa65();
    const signature = signMlDsa65(new TextEncoder().encode(message), keys.secretKey);
    setPk(toHex(keys.publicKey));
    setSig(toHex(signature));
  }

  async function getNonce(): Promise<string | null> {
    const res = await fetch("/api/segwit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "auth", message, accountId }),
    });
    const body = (await res.json()) as { ok: boolean; nonce?: string; auth?: string; detail?: string };
    if (!body.ok || !body.nonce || !body.auth) {
      setReceipt(body.detail ?? "The desk did not issue a nonce.");
      return null;
    }
    setNonce(body.nonce);
    setAuthLine(body.auth);
    return body.auth;
  }

  async function signAccount() {
    const auth = await getNonce();
    if (!auth || auth !== segwitAuthMessage(accountId, messageSha384(message), auth.split("\n")[3] ?? "")) return;
    const eth = (window as unknown as { ethereum?: { request: (args: unknown) => Promise<string> } }).ethereum;
    if (!eth) {
      setReceipt("No wallet on this page. Paste a personal_sign of the auth line, or use MetaMask.");
      return;
    }
    const accounts = (await eth.request({ method: "eth_requestAccounts" })) as unknown as string[];
    const address = accounts[0];
    const signed = await eth.request({ method: "personal_sign", params: [auth, address] });
    setEcdsa(signed);
  }

  async function readFile() {
    setBusy(true);
    try {
      const res = await fetch(`/api/segwit?file=${encodeURIComponent(fileId)}`);
      const body = await res.json();
      if (body.contentsBase64) {
        const { contentsBase64, ...rest } = body;
        setReceipt(JSON.stringify({ ...rest, contentsBase64Bytes: contentsBase64.length }, null, 2));
      } else {
        setReceipt(JSON.stringify(body, null, 2));
      }
    } catch {
      setReceipt("The file query did not answer.");
    } finally {
      setBusy(false);
    }
  }

  async function anchor() {
    setBusy(true);
    try {
      const res = await fetch("/api/segwit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, accountId, mldsaPkHex: pk, mldsaSigHex: sig, ecdsaSigHex: ecdsa, nonce }),
      });
      const body = await res.json();
      setReceipt(JSON.stringify(body, null, 2));
    } catch {
      setReceipt("The witness route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">Public witness</p>
      <h1 className="mt-2 font-serif text-4xl">The signature stays whole</h1>
      <QuickRun ids={["witness"]} />
      <p className="mt-4 text-lg leading-relaxed text-ink/90">{SEGWIT_HONESTY}</p>
      <p className="mt-2 font-mono text-xs text-muted">Topic {TOPIC_ID}. zk is false. The mirror returns the chunks. The free mirror does not return file contents.</p>
      <section className="mt-8 space-y-4 rounded border border-line bg-paper p-4">
        <label className="block font-mono text-xs">
          Account id
          <input className="mt-1 w-full rounded border border-line p-2" value={accountId} onChange={(e) => setAccountId(e.target.value.trim())} placeholder="0.0.11353312" />
        </label>
        <label className="block font-mono text-xs">
          Message
          <textarea className="mt-1 w-full rounded border border-line p-2" rows={4} value={message} maxLength={SEGWIT_LIMITS.messageMaxChars} onChange={(e) => { setMessage(e.target.value); setNonce(""); setEcdsa(""); }} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={cutLattice} className="rounded bg-ink px-4 py-2 font-mono text-sm text-paper">
            Cut lattice signature
          </button>
          <button type="button" onClick={signAccount} className="rounded border border-ink px-4 py-2 font-mono text-sm">
            Sign with MetaMask
          </button>
          <button type="button" disabled={busy || !pk || !sig || !ecdsa || !accountId || !nonce} onClick={anchor} className="rounded bg-ink px-4 py-2 font-mono text-sm text-paper disabled:opacity-50">
            {busy ? "Writing" : "Anchor"}
          </button>
        </div>
        <p className="font-mono text-xs text-muted">Lattice signature {sig ? `${sig.length / 2} bytes` : "not cut"}. Account signature {ecdsa ? "present" : "missing"}.</p>
        <p className="font-mono text-xs text-muted">
          Limits: message up to {SEGWIT_LIMITS.messageMaxChars} characters, {SEGWIT_LIMITS.writesPerIpPerHour} writes per hour per
          address, {SEGWIT_LIMITS.writesPerAccountPerDay} per day per account (a {SEGWIT_LIMITS.writesPerDayGlobal}-a-day desk total is only a cost
          backstop). The caps are checked before you pay. Each write needs a one-time nonce from the
          desk ({SEGWIT_LIMITS.nonceTtlMinutes} minutes). Signing asks for it.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || !accountId} onClick={() => void getNonce()} className="rounded border border-line px-3 py-1 font-mono text-xs disabled:opacity-50">
            Get nonce only (to sign elsewhere)
          </button>
        </div>
        {authLine ? <pre className="overflow-x-auto rounded bg-ink/5 p-2 font-mono text-[11px]">{authLine}</pre> : null}
        <label className="block font-mono text-xs">
          Or paste the personal_sign hex of the line above
          <input className="mt-1 w-full rounded border border-line p-2" value={ecdsa} onChange={(e) => setEcdsa(e.target.value.trim())} />
        </label>
        {receipt ? <pre className="overflow-x-auto rounded bg-ink/5 p-3 font-mono text-xs">{receipt}</pre> : null}
      </section>
      <section className="mt-8 space-y-4 rounded border border-line bg-paper p-4">
        <p className="font-serif text-2xl">Read a file the mirror hides</p>
        <p className="text-lg leading-relaxed">The free mirror returns 404 for file contents. This query asks a consensus node and checks the lattice signature inside. The desk pays at most {SEGWIT_LIMITS.fileQueryMaxHbar} ℏ per read, only for files named on topic {TOPIC_ID}, {SEGWIT_LIMITS.fileReadsPerIpPerHour} reads per hour per address. Results are cached.</p>
        <label className="block font-mono text-xs">
          File id
          <input className="mt-1 w-full rounded border border-line p-2" value={fileId} onChange={(e) => setFileId(e.target.value.trim())} />
        </label>
        <button type="button" disabled={busy || !fileId} onClick={readFile} className="rounded bg-ink px-4 py-2 font-mono text-sm text-paper disabled:opacity-50">
          {busy ? "Reading" : "Read file"}
        </button>
      </section>
    </main>
  );
}
