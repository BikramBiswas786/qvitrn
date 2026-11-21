import { useEffect, useState } from "react";
import { closeStarknetSession, openStarknetSession, starknetSessionStatus, type StarknetSessionState } from "./client";
import { STARKNET_COPY } from "./copy";

const btn = "min-h-11 border border-ink px-3 font-mono text-xs";

/** Person 2 desk code → short write session for Starknet Sepolia only. */
export function StarknetSessionBox({ deskId = "" }: { deskId?: string }) {
  const [state, setState] = useState<StarknetSessionState | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    starknetSessionStatus().then(setState).catch(() => setState({ ok: false, detail: "Session status unavailable." }));
  }, []);

  async function open() {
    setBusy(true);
    try {
      const next = await openStarknetSession(code, deskId);
      setNote(next.detail || "");
      if (next.ok) setState({ ...next, active: true, configured: true });
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  async function close() {
    setBusy(true);
    try {
      const next = await closeStarknetSession();
      setNote(next.detail || "");
      setState((prev) => ({ ...(prev || { ok: true }), active: false }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 border border-line p-2 text-sm" data-testid="starknet-session">
      {state?.active ? (
        <p>
          Person 2 write session open until {state.expiresAt ? new Date(state.expiresAt).toLocaleTimeString() : "it expires"}. Key {String(state.fingerprint || "").slice(0, 16)}…{" "}
          <button type="button" className={btn} disabled={busy} onClick={() => void close()}>Close session</button>
        </p>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <p className="w-full">{state && state.configured === false ? "Live Starknet writes are not configured on this server. Every press is a signed dry run." : STARKNET_COPY.sessionNeeded}</p>
          <input type="password" autoComplete="off" className="min-h-11 border border-line bg-paper px-2 font-mono text-xs" placeholder="Person 2 desk code" value={code} onChange={(event) => setCode(event.target.value)} data-testid="starknet-desk-code" />
          <button type="button" className={btn} disabled={busy || code.length < 8} onClick={() => void open()} data-testid="starknet-open-session">Open write session</button>
        </div>
      )}
      {note ? <p className="mt-1 font-mono text-xs">{note}</p> : null}
    </div>
  );
}
