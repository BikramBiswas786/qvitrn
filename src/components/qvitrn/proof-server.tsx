import { useEffect, useState } from "react";
import { DEFAULT_PROOF_SERVER, isLocalProofServer, readProofServerUrl, writeProofServerUrl } from "@/lib/midnight/proof-server.mjs";

export function ProofServerPanel() {
  const [url, setUrl] = useState(DEFAULT_PROOF_SERVER);
  const [draft, setDraft] = useState(DEFAULT_PROOF_SERVER);
  const [live, setLive] = useState<"unknown" | "up" | "down">("unknown");

  useEffect(() => {
    const stored = readProofServerUrl();
    setUrl(stored);
    setDraft(stored);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4000);
    setLive("unknown");
    fetch(url, { mode: "no-cors", signal: controller.signal })
      .then(() => setLive("up"))
      .catch(() => setLive("down"))
      .finally(() => window.clearTimeout(timer));
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [url]);

  const remote = !isLocalProofServer(url);
  return (
    <section className="mt-3 border border-line p-3 text-sm" data-testid="proof-server">
      <p className="font-serif text-lg">Proof server</p>
      <p className="mt-1">
        Active URL <span className="break-all font-mono text-xs" data-testid="proof-server-url">{url}</span>
        {" · "}
        <span data-testid="proof-server-live">{live === "up" ? "reachable" : live === "down" ? "not reachable" : "checking"}</span>
      </p>
      <p className="mt-1">Compact calls send private witnesses to this URL. The default is your own machine. This site does not run a proof server.</p>
      {remote ? (
        <p className="mt-2 border border-line px-2 py-2" data-testid="proof-server-remote">
          Remote proof server. It will see your private inputs. Use demo data only.
        </p>
      ) : null}
      <label className="mt-2 block">
        Proof server URL
        <input className="mt-1 block w-full border border-line bg-paper px-2 py-1 font-mono text-xs" value={draft} onChange={(event) => setDraft(event.target.value)} spellCheck={false} />
      </label>
      <button
        type="button"
        className="mt-2 min-h-11 border border-line px-2 font-mono text-[11px]"
        onClick={() => {
          const next = writeProofServerUrl(draft);
          setUrl(next);
          setDraft(next);
        }}
      >
        Save proof server URL
      </button>
      {live === "down" ? (
        <p className="mt-2">
          Start one locally with Docker, then leave this URL at <span className="font-mono">http://localhost:6300</span>:
          <span className="mt-1 block break-all font-mono text-xs">docker run -p 6300:6300 midnightntwrk/proof-server:9.0.2</span>
          A page served over HTTPS may block plain http://localhost. If the check stays red in Chrome, Firefox, or Safari, run the desk from a local checkout.
        </p>
      ) : null}
    </section>
  );
}
