import { useState } from "react";
import {
  batchCost,
  cutSealedTicket,
  cutTicket,
  openSealed,
  openWithForeignKey,
  sealBatch,
  sealDispatch,
  verifyLine,
  verifyTicket,
} from "@/lib/continuity/batchseal.mjs";

const SAMPLE = "invoice 1041\nexhibit A kappa\nvault digest line\naction digest line";

type BatchResult = {
  ok: boolean;
  detail: string;
  ms?: number;
  pack?: { leaves: { kem?: string }[] };
  recipient?: { secretKey: string };
  ticket?: unknown;
  trust?: unknown;
};

function asBatch(value: unknown): BatchResult {
  if (!value || typeof value !== "object") return { ok: false, detail: "batch refused" };
  const row = value as BatchResult;
  return { ...row, detail: row.detail ?? "batch refused" };
}

export function QuantumBatch({ mode = "issue" }: { mode?: "issue" | "check" }) {
  const [raw, setRaw] = useState(SAMPLE);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(
    mode === "check"
      ? "A local ticket proves one line. It does not ask the topic, and it does not replace the mirror check below."
      : "One category-5 pair will cover every line. The paid topic stamp on this page is a separate receipt: ML-DSA-65 on the public topic, while this pair stays local.",
  );
  const [rows, setRows] = useState<{ line: string; ok: boolean; detail: string }[]>([]);

  async function run() {
    const lines = raw.split("\n").map((line) => line.trim()).filter((line) => line.length > 0).slice(0, 32);
    setBusy(true);
    setRows([]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      const pub = asBatch(sealBatch(lines));
      const hid = asBatch(sealDispatch(lines));
      if (!pub.ok || !pub.pack || !hid.ok || !hid.pack || !hid.recipient) {
        setNote(pub.detail || hid.detail || "batch refused");
        return;
      }
      const cost = batchCost(pub.pack);
      const checked = lines.map((line) => {
        const result = asBatch(verifyLine(pub.pack, line, pub.trust));
        return { line, ok: result.ok, detail: result.detail };
      });
      const tampered = asBatch(verifyLine(pub.pack, `${lines[0]} `, pub.trust));
      checked.push({
        line: `${lines[0]} (one extra space)`,
        ok: tampered.ok,
        detail: tampered.detail,
      });
      const ticket = asBatch(cutTicket(pub.pack, lines[0], pub.trust));
      const own = asBatch(verifyTicket(ticket.ticket, lines[0], pub.trust));
      const other = asBatch(verifyTicket(ticket.ticket, lines[1] ?? "", pub.trust));
      const ticketBody = JSON.stringify(ticket.ticket ?? {});
      checked.push({
        line: "public ticket for line 1",
        ok: ticket.ok && own.ok && !other.ok && lines.slice(1).every((line) => line.length >= 8 && !ticketBody.includes(line)),
        detail: ticket.detail,
      });
      const opened = asBatch(openSealed(hid.pack, hid.recipient.secretKey, 0, hid.trust)) as BatchResult & { plaintext?: string };
      const refused = asBatch(openWithForeignKey(hid.pack, hid.trust));
      const packed = JSON.stringify(hid.pack);
      const absent = lines.every((line) => line.length >= 8 && !packed.includes(line));
      const sealedTicket = asBatch(cutSealedTicket(hid.pack, 0, hid.trust));
      const omits = Boolean(sealedTicket.ok && sealedTicket.ticket && hid.pack.leaves[1]?.kem && !JSON.stringify(sealedTicket.ticket).includes(hid.pack.leaves[1].kem));
      checked.push({ line: "sealed pack", ok: absent, detail: absent ? "plaintext is absent" : "plaintext leaked" });
      checked.push({
        line: "recipient opens line 1",
        ok: opened.ok === true && opened.plaintext === lines[0],
        detail: opened.detail,
      });
      checked.push({ line: "foreign recipient key", ok: refused.ok, detail: refused.detail });
      checked.push({
        line: "sealed ticket omits the other ciphertext",
        ok: omits,
        detail: sealedTicket.detail,
      });
      setRows(checked);
      setNote(
        `${pub.detail} ${pub.ms ?? 0} ms. Shared signature ${cost.signatureChars} characters. Signing each line alone would be about ${cost.separateSlhChars} characters. Sealed dispatch ${hid.ms ?? 0} ms. ${absent ? "The plaintext is absent." : "Plaintext leaked."} ${refused.ok ? "Foreign key was accepted." : "Wrong key refused."}`,
      );
    } catch (error) {
      setNote(error instanceof Error ? error.message : "batch failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ruled bg-paper px-3 py-3">
      <h2 className="font-serif text-2xl">{mode === "check" ? "Check one line, not the whole list" : "One signature for the whole list"}</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        ML-DSA-87 and SLH-DSA-SHA2-256f sign one SHA-512 Merkle root. Both are category 5, the highest published parameter set for these algorithms. A public ticket proves one line and leaves the others out. A sealed line is AES-256-GCM under ML-KEM-1024, P-384, and X25519, and the recipient fingerprint is inside the signature. Separate from the ML-DSA-65 topic stamp. One process. Not an audit.
      </p>
      <label className="mt-3 block font-mono text-xs text-muted" htmlFor={mode === "check" ? "quantum-check-lines" : "quantum-lines"}>
        One item per line, 2 to 32
      </label>
      <textarea
        id={mode === "check" ? "quantum-check-lines" : "quantum-lines"}
        data-testid={mode === "check" ? "quantum-check-lines" : "quantum-lines"}
        className="mt-1 min-h-28 w-full bg-paper px-2 py-2 font-mono text-xs text-ink"
        value={raw}
        onChange={(event) => setRaw(event.target.value)}
      />
      <button
        type="button"
        data-testid={mode === "check" ? "quantum-check" : "quantum-seal"}
        className="mt-3 min-h-11 bg-seal px-3 text-sm text-seal-ink disabled:opacity-40"
        disabled={busy}
        onClick={run}
      >
        {busy ? "Signing the root…" : mode === "check" ? "Check a local ticket" : "Seal the list once"}
      </button>
      <p className="mt-3 text-sm" role="status" data-testid={mode === "check" ? "quantum-check-status" : "quantum-status"}>
        {note}
      </p>
      {rows.length > 0 && (
        <ul className="mt-3 divide-y divide-line border border-line" data-testid={mode === "check" ? "quantum-check-rows" : "quantum-rows"}>
          {rows.map((row) => (
            <li key={row.line} className="px-3 py-2 font-mono text-xs">
              {row.ok ? "pass" : "fail"} · {row.line}
              <span className="mt-1 block text-muted">{row.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
