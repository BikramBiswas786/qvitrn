import { useState } from "react";
import { rehearsePost } from "@/lib/continuity/post.mjs";

type Report = {
  ok: boolean;
  steps: { id: string; ok: boolean; detail: string }[];
  ms: number;
  status: string;
};

export function PostDesk() {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");

  async function run() {
    setBusy(true);
    setError("");
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      setReport((await rehearsePost()) as Report);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "post failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 border border-line bg-paper p-4" data-testid="post-desk">
      <h2 className="font-serif text-2xl">Send, alias, and calendar sync</h2>
      <p className="mt-2 text-sm leading-relaxed">
        Private mail you hold in your hand. An alias is a signed hybrid public card whose id is a hash of its keys, a separate inbox file, and a device key that never leaves this process, and every letter is sealed to all three and signed with ML-DSA-87. Delivery runs through a real SMTP listener and name lookup on 127.0.0.1 (in the node test), and only for names in the signed alias directory file you loaded. Anyone else gets a 550, and the session ends there, so nothing after it is read. MAIL FROM has to name a listed sender card, and that card has to have signed the letter. A letter opens only with the sender's signed card and a delivery receipt signed by the mail host your trust root pins; a letter handed over outside the handshake stays shut. A calendar event only counts when its organizer's card holds the signing key. A letter opens once from its files: the device key is wiped the moment it opens. To read it again, keep it in a sealed letter store, a file locked with your passphrase (scrypt, AES-256-GCM) that holds no plaintext and no key from the alias or inbox files. Calendars merge and export to ICS, served locally in the node test. Nothing touches the public internet, and this page itself binds no ports. Roadmap: protection against a snapshot taken before the key wipe.
      </p>
      <button type="button" data-testid="post-run" className="mt-3 min-h-11 bg-seal px-3 font-mono text-xs text-seal-ink disabled:opacity-40" disabled={busy} onClick={run}>
        {busy ? "Running the post…" : "Run send, sync, and calendar merge"}
      </button>
      {error ? <p className="mt-3 text-sm">{error}</p> : null}
      {report ? (
        <>
          <p className="mt-3 text-sm" data-testid="post-status" role="status">
            {report.status}
          </p>
          <ul className="mt-3 divide-y divide-line border border-line" data-testid="post-steps">
            {report.steps.map((step) => (
              <li key={step.id} className="px-3 py-2 font-mono text-xs">
                {step.ok ? "pass" : "fail"} · {step.id}
                <span className="mt-1 block text-muted">{step.detail}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
