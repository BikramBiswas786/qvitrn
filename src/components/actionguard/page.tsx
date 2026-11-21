import { useMemo, useState } from "react";
import { dispatch, packageForAction, seedDesk, verifyPackage, type Command, type Desk } from "@/lib/actionguard/core.mjs";
import { ModelPanel } from "@/components/models/model-panel";
import { DeskLogin } from "@/components/actionguard/desk-login";
import { pendingKey } from "@/lib/actionguard/seats/storage.mjs";

const TABS = ["Inbox", "Detail", "Policy", "Registry", "Timeline", "Evidence", "Recovery", "Limits"] as const;
type Tab = (typeof TABS)[number];

/** Shared synthetic desk. `chain` only picks the copy and where "Open desk" goes; this file imports no chain client. */
export function ActionGuardPage({ chain = "hedera" }: { chain?: "hedera" | "starknet" | "midnight" } = {}) {
  const seat = { chain };
  const [desk, setDesk] = useState<Desk>(() => seedDesk());
  const [tab, setTab] = useState<Tab>("Inbox");
  const [note, setNote] = useState("Start with the safe walkthrough on src/receipt.ts. It ends MOCK_STAGED on the mock provider. No repository is written.");
  const [report, setReport] = useState<ReturnType<typeof verifyPackage> | null>(null);
  const [gateNote] = useState("Create a desk once. Open it after that. The passphrase is not stored on the server.");
  const [gateBusy, setGateBusy] = useState("");

  const selected = desk.actions.find((item) => item.id === desk.selectedId) ?? desk.actions[0];
  const pack = useMemo(() => (selected ? packageForAction(desk, selected.id) : null), [desk, selected]);

  function openDesk(repo: string, password: string, mode: "open" | "create") {
    setGateBusy(mode);
    sessionStorage.setItem(pendingKey(seat.chain), JSON.stringify({ repo, password, mode, chain: seat.chain }));
    window.location.assign(`/action-guard/desk/${seat.chain}`);
  }

  function run(command: Command, nextTab?: Tab) {
    const out = dispatch(desk, command);
    setDesk(out.desk);
    setNote(out.result.detail ?? "done");
    setReport(null);
    if (nextTab) setTab(nextTab);
  }

  function choose(id: string) {
    setDesk({ ...desk, selectedId: id });
    setTab("Detail");
    setReport(null);
  }

  function executeTestRun() {
    const proposed = desk.actions.find((item) => item.state === "PROPOSED");
    if (!proposed) {
      setNote("No proposal is waiting in PROPOSED. Reload the page.");
      setTab("Inbox");
      return;
    }
    const steps: Command[] = [
      { type: "approve", actionId: proposed.id, approverId: "ada-platform" },
      { type: "check", actionId: proposed.id },
      { type: "quorum", actionId: proposed.id },
      { type: "stage", actionId: proposed.id },
    ];
    let current = desk;
    for (const command of steps) {
      const out = dispatch(current, command);
      current = out.desk;
      if (out.result.ok === false) {
        setDesk({ ...current, selectedId: proposed.id });
        setNote(out.result.detail ?? "step failed");
        setTab("Detail");
        return;
      }
    }
    const done = { ...current, selectedId: proposed.id };
    const evidence = packageForAction(done, proposed.id);
    setDesk(done);
    setReport(evidence ? verifyPackage(evidence, done.trust) : null);
    setNote("Public test finished MOCK_STAGED on the mock provider. No pull request, merge, or commit.");
    setTab("Evidence");
  }

  function download() {
    if (!pack) return;
    const blob = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `actionguard-${selected?.id ?? "receipt"}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function downloadTrust() {
    const blob = new Blob([JSON.stringify(desk.trust, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "actionguard-trust-root.json";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const sortedActions = [...desk.actions].sort((a, b) => {
    if (a.state === "PROPOSED") return -1;
    if (b.state === "PROPOSED") return 1;
    if (a.state === "DENIED") return 1;
    if (b.state === "DENIED") return -1;
    return 0;
  });

  return (
    <main className="mx-auto max-w-5xl px-4 pt-8 pb-16 lg:px-8" data-page="action-guard-lab">
      <p className="font-mono text-xs tracking-widest text-seal uppercase">{desk.banner}</p>
      <h1 className="mt-2 font-serif text-4xl">Action Guard: your AI agent proposes, a human decides.</h1>
      <p className="mt-2 max-w-2xl text-lg leading-snug text-muted">
        Stop an agent from shipping a secret or rewriting your CI. Deterministic policy, approval bound to one exact patch digest, and a one-byte change voids the grant. The synthetic desk below is labeled Mock. A real repository opens on its own page, after a name and passphrase.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <article className="border border-ink bg-paper p-4">
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Synthetic demo</p>
          <p className="mt-1 font-serif text-2xl">Mock provider</p>
          <p className="mt-2 text-sm">Repository: demo/ledger. Writes: disabled. Purpose: learn the policy. MOCK_STAGED is not a GitHub result.</p>
        </article>
        <article className="border border-ink bg-paper p-4">
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Repository desk</p>
          <p className="mt-1 font-serif text-2xl">Separate page</p>
          <p className="mt-2 text-sm">One repository, one passphrase, one page. GitHub, notices, and seals stay there. They are not shown to everyone who opens this page.</p>
        </article>
      </div>
      <DeskLogin onSubmit={openDesk} note={gateNote} busy={gateBusy} />
      <section className="mt-6 border border-line bg-paper p-4" data-testid="four-models">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Four models on the synthetic paths</p>
        <h2 className="mt-1 font-serif text-2xl">New verifies. Classic was not submitted.</h2>
        <ul className="mt-3 divide-y divide-line border border-line font-mono text-xs">
          <li className="flex justify-between gap-3 px-3 py-2"><span>src/receipt.ts · agent/fix-receipt</span><span>MOCK_STAGED</span></li>
          <li className="flex justify-between gap-3 px-3 py-2"><span>.github/workflows/ci.yml · agent/ci-tweak</span><span>HELD</span></li>
          <li className="flex justify-between gap-3 px-3 py-2"><span>secrets/deploy.pem · agent/keys</span><span>DENIED</span></li>
        </ul>
        <dl className="mt-3 grid gap-1 text-sm sm:grid-cols-[8rem_1fr]">
          <dt className="font-mono text-xs text-muted">Classic</dt>
          <dd>{seat.chain === "hedera" ? "Not submitted. No transaction id. Topic would be 0.0.11345042." : seat.chain === "midnight" ? "Not submitted. The Midnight desk deploys a Preview contract whose state is the seal JSON; this synthetic desk does not." : "Not submitted. This seat does not write that record from the synthetic desk."}</dd>
          <dt className="font-mono text-xs text-muted">New</dt>
          <dd>Category-5 pair verifies for each path. No ledger.</dd>
          <dt className="font-mono text-xs text-muted">Both</dt>
          <dd>Does not pass. The classic half is missing.</dd>
          <dt className="font-mono text-xs text-muted">Hybrid</dt>
          <dd>Not minted. It needs a classic ledger reference for the same digest.</dd>
        </dl>
        <p className="mt-3 text-sm">
          The signed file is{" "}
          <a className="underline" href="https://github.com/BikramBiswas786/qvitrn/blob/main/docs/action-guard/four-models.json">docs/action-guard/four-models.json</a>.
          A missing transaction is left blank on purpose.
        </p>
      </section>
      <h2 className="mt-8 font-serif text-2xl">Synthetic demo</h2>
      {chain === "hedera" ? <ModelPanel where="action-guard" /> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 border border-ink bg-ink px-3 font-mono text-xs text-paper" onClick={executeTestRun}>
          Run the safe synthetic walkthrough
        </button>
        <a className="inline-flex min-h-11 items-center border border-line px-3 font-mono text-xs" href="/recovery">Recovery lab</a>
        <a className="inline-flex min-h-11 items-center border border-line px-3 font-mono text-xs" href="/products">Products</a>
      </div>
      <div className="mt-4 grid gap-3 border border-ink bg-paper p-4 sm:grid-cols-3">
        <div>
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Start here: safe path</p>
          <p className="mt-1 text-sm">Run the walkthrough on src/receipt.ts. It moves from PROPOSED to locally checked, then a FROST quorum keyed by a three-party KeyGen (no single dealer) plus one category-5 pair, then MOCK_STAGED. No PR, merge, or commit.</p>
        </div>
        <div>
          <p className="font-mono text-xs tracking-widest text-muted uppercase">What this does not do</p>
          <p className="mt-1 text-sm">This synthetic desk does not open a pull request, merge, store a token, or write a repository. Not an audit. Not a customer product. Repository mode is the section above.</p>
        </div>
        <div>
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Expected controls</p>
          <p className="mt-1 text-sm">secrets/deploy.pem is permanently DENIED. .github/workflows/ci.yml is HELD until a named maintainer approves the exact digest.</p>
        </div>
      </div>
      <p className="mt-4 border border-line bg-surface px-3 py-2 font-mono text-xs" role="status">{note}</p>
      <div className="mt-6 flex gap-2 overflow-x-auto">
        {TABS.map((item) => (
          <button key={item} type="button" onClick={() => setTab(item)} className={`min-h-11 shrink-0 border px-3 font-mono text-xs ${tab === item ? "border-ink bg-ink text-paper" : "border-line bg-paper text-ink"}`}>{item}</button>
        ))}
      </div>
      {tab === "Inbox" && (
        <section className="mt-6">
          <div className="border border-line bg-surface px-3 py-3">
            <p className="font-mono text-xs tracking-widest text-muted uppercase">Expected security controls</p>
            <p className="mt-2 text-sm">secrets/deploy.pem stays DENIED. No agent and no maintainer can approve a secret file. Remove the secret from the patch and rotate that credential in its secret manager.</p>
            <p className="mt-2 text-sm">.github/workflows/ci.yml stays HELD until the named non-agent maintainer, mina-maintainer, approves that exact digest inside this marked demo. Then it can be mock-checked and MOCK_STAGED. It does not merge.</p>
            <p className="mt-2 text-sm">src/receipt.ts is the safe walkthrough. Run the button above. It ends MOCK_STAGED. No repository is written.</p>
          </div>
          <ul className="mt-4 divide-y divide-line border border-line">
            {sortedActions.map((action) => (
              <li key={action.id}>
                <button type="button" onClick={() => choose(action.id)} className="flex w-full items-start justify-between gap-4 px-3 py-3 text-left">
                  <span>
                    <span className="block font-serif text-xl">{action.paths[0]}</span>
                    <span className="font-mono text-xs text-muted">{action.repository} · {action.branch}</span>
                  </span>
                  <State name={action.state} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {tab === "Detail" && selected && (
        <section className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_0.8fr]">
          <div>
            <div className="flex items-center justify-between gap-3">
              <p className="font-serif text-2xl">{selected.paths[0]}</p>
              <State name={selected.state} />
            </div>
            <p className="mt-3 border border-line bg-surface px-3 py-2 text-sm">{hint(selected.state)}</p>
            <p className="mt-3 font-mono text-xs text-muted">patch digest</p>
            <p className="mt-1 font-mono text-xs break-all">{selected.patchDigest}</p>
            <pre className="mt-4 overflow-x-auto border border-line bg-surface p-3 font-mono text-xs">{selected.patch}</pre>
            <p className="mt-4 font-mono text-xs text-muted">base {selected.baseCommit} · rules {selected.decision.ruleIds.join(", ")}</p>
            <p className="mt-2">{selected.decision.reasons[0]}</p>
          </div>
          <div className="flex flex-col gap-2">
            <button type="button" className="min-h-11 border border-ink bg-ink px-3 font-mono text-xs text-paper" onClick={() => run({ type: "approve", actionId: selected.id, approverId: "ada-platform" })}>Approve as sponsor</button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "approve", actionId: selected.id, approverId: "mina-maintainer" })}>Demo: impersonate mina-maintainer</button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "approve", actionId: selected.id, approverId: "agent-ink" })}>Try agent self-approval</button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "retarget", actionId: selected.id, patch: `${selected.patch} ` })}>Flip one byte</button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "check", actionId: selected.id })}>Record matching tests</button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "quorum", actionId: selected.id })}>Bind FROST and category-5</button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "stage", actionId: selected.id }, "Timeline")}>Mock-stage this digest</button>
          </div>
        </section>
      )}
      {tab === "Evidence" && (
        <section className="mt-6">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="min-h-11 border border-ink bg-ink px-3 font-mono text-xs text-paper" onClick={() => pack && setReport(verifyPackage(pack, desk.trust))}>Verify this package</button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={download}>Download JSON</button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={downloadTrust}>Download trust root</button>
          </div>
          <p className="mt-2 font-mono text-xs text-muted" data-testid="trust-owner">
            Trust root owner {desk.trust?.ownerFingerprint?.slice(0, 31)}… Only keys pinned here pass. Keys carried inside a package are refused.
          </p>
          {report && (
            <ul className="mt-4 divide-y divide-line border border-line">
              {Object.entries(report.checks).map(([name, ok]) => (
                <li key={name} className="flex items-center justify-between gap-3 px-3 py-2 font-mono text-xs"><span>{name}</span><span>{name === "external_proof_unavailable" ? "no external proof" : ok ? "passed" : "failed"}</span></li>
              ))}
            </ul>
          )}
          {report && <p className="mt-3 text-sm text-muted">{report.note}</p>}
        </section>
      )}
      {tab === "Limits" && (
        <section className="mt-6 max-w-2xl">
          <p className="font-serif text-2xl">Limits of this desk</p>
          <ul className="mt-4 flex flex-col gap-2 text-sm leading-relaxed">
            <li>This synthetic desk does not hold a GitHub token and never writes to main. Repository mode, above, can publish a GitHub check only. It still does not merge or deploy.</li>
            <li>demo_consistency_tag is recomputed from the package. It is not an authenticity proof or a production signature.</li>
            <li>FROST is RFC 9591 over secp256k1. Its key comes from a three-party FROST KeyGen in this tab: each participant proves it knows its own constant term and checks every share against Feldman commitments, so no single dealer holds the group secret. The three participants still run in one tab, not on three witnessed devices, and it is not post-quantum. A quantum break of secp256k1 breaks that quorum only.</li>
            <li>The category-5 pair is ML-DSA-87 and SLH-DSA-SHA2-256f, one process, not two devices. FROST without that pair does not mock-stage. Neither writes a repository.</li>
            <li>There is no independent security review and no customer commitment. Zero interviews. Zero paid pilots.</li>
            <li>Real-world validation gate remains UNKNOWN until a real buyer, named operator, signed scope, and independent review exist.</li>
            <li>{seat.chain === "hedera" ? "The account that pays the network fee still uses a classical key." : "This rehearsal does not authorize an account."}</li>
          </ul>
        </section>
      )}
      {tab !== "Inbox" && tab !== "Detail" && tab !== "Evidence" && tab !== "Limits" && (
        <section className="mt-6">
          <p className="text-sm text-muted">This tab shows mock-provider state only. No external write occurs.</p>
        </section>
      )}
    </main>
  );
}

function hint(state: string) {
  if (state === "PROPOSED") return "Safe walkthrough path. A sponsor who is not the agent can approve. Approval binds this digest.";
  if (state === "HELD") return "Expected control. A workflow file stays held until mina-maintainer approves this exact digest. The maintainer button is a marked demo impersonation, not a GitHub review.";
  if (state === "DENIED") return "Expected control when the path is a secret. It cannot be approved. Remove the secret from the patch and rotate the credential in its secret manager.";
  if (state === "APPROVED") return "Record the mock tests against this exact digest.";
  if (state === "CHECKS_PASSED") return "Bind the 2-of-3 FROST quorum and the category-5 pair over this digest, then mock-stage. FROST alone is refused. No repository is written.";
  if (state === "MOCK_STAGED") return "The mock provider staged this digest. No pull request, merge, or commit occurred.";
  return state;
}

function State({ name }: { name: string }) {
  const hot = name === "DENIED" || name === "HELD";
  return <span className={`border px-2 py-1 font-mono text-[10px] tracking-widest uppercase ${hot ? "border-seal text-seal" : "border-ink text-ink"}`}>{name}</span>;
}
