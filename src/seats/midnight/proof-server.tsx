import { useEffect, useState } from "react";
import { DEFAULT_PROOF_SERVER, isLocalProofServer, readProofServerUrl, writeProofServerUrl } from "@/lib/midnight/proof-server.mjs";

export function ProofServerPanel({ inWallet = false }: { inWallet?: boolean }) {
  const [url, setUrl] = useState(DEFAULT_PROOF_SERVER);
  const [draft, setDraft] = useState(DEFAULT_PROOF_SERVER);
  const [live, setLive] = useState<"unknown" | "checking" | "up" | "down">("unknown");

  useEffect(() => {
    const stored = readProofServerUrl();
    setUrl(stored);
    setDraft(stored);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4000);
    setLive("checking");
    fetch(stored, { mode: "no-cors", signal: controller.signal })
      .then(() => setLive("up"))
      .catch(() => setLive("down"))
      .finally(() => window.clearTimeout(timer));
  }, []);

  function probe() {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4000);
    setLive("checking");
    fetch(url, { mode: "no-cors", signal: controller.signal })
      .then(() => setLive("up"))
      .catch(() => setLive("down"))
      .finally(() => window.clearTimeout(timer));
  }

  const remote = !isLocalProofServer(url);
  const tone = live === "up" ? "bg-[#1f7a3a]" : live === "down" ? "bg-[#9a4030]" : "bg-[#8a7a55]";
  const label = live === "up" ? "green · reachable" : live === "down" ? "red · not reachable" : live === "checking" ? "checking" : "not checked yet";
  return (
    <section className="mt-3 border border-line p-3 text-sm" data-testid="proof-server">
      <p className="font-serif text-lg">Proof server</p>
      <p className="mt-1 flex flex-wrap items-center gap-2">
        <span className={`inline-block h-3 w-3 rounded-full ${tone}`} data-testid="proof-server-dot" aria-hidden="true" />
        <span data-testid="proof-server-live">{label}</span>
        <span className="break-all font-mono text-xs" data-testid="proof-server-url">{url}</span>
        <button type="button" className="min-h-9 border border-ink px-2 font-mono text-xs" onClick={probe} data-testid="proof-server-check">
          Check this proof server
        </button>
      </p>
      <p className="mt-1">For most visitors: install 1AM. It proves inside the wallet with WASM. No Docker, no localhost, no witness leaves your machine. Lace needs proof server 9.0.2 on this computer at http://localhost:6300. This hosted page cannot reach a server that is not running on your computer. Prove once on Action Guard stays in the browser and does not call this URL.</p>
      <p className="mt-1 break-all font-mono text-xs">docker run -p 6300:6300 midnightntwrk/proof-server:9.0.2</p>
      {inWallet ? (
        <p className="mt-2 border border-line px-2 py-2" data-testid="proof-server-wallet">
          1AM proves inside the wallet. This localhost check is not used for sign-in, and a red dot does not block it.
        </p>
      ) : remote ? (
        <p className="mt-2 border border-line px-2 py-2" data-testid="proof-server-remote">
          Remote proof server refused. It would see your private inputs. Only http://localhost:6300 or http://127.0.0.1:6300 can be saved.
        </p>
      ) : (
        <p className="mt-2 border border-line px-2 py-2" data-testid="proof-server-local-warning">
          Not reachable from this hosted page. 1AM does not use it, and sign-in does not wait for it. Lace needs this server only for a Compact prove.
        </p>
      )}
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
      {live === "down" && !inWallet ? (
        <p className="mt-2">
          Start one locally with Docker, then leave this URL at <span className="font-mono">http://localhost:6300</span>:
          <span className="mt-1 block break-all font-mono text-xs">docker run -p 6300:6300 midnightntwrk/proof-server:9.0.2</span>
          A page served over HTTPS may block plain http://localhost. If the check stays red in Chrome, Firefox, or Safari, run the desk from a local checkout.
        </p>
      ) : null}
    </section>
  );
}