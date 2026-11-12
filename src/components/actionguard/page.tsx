import { useMemo, useState } from "react";
import { dispatch, packageForAction, seedDesk, verifyPackage, type Command, type Desk } from "@/lib/actionguard/core.mjs";

const TABS = ["Inbox", "Detail", "Policy", "Registry", "Timeline", "Evidence", "Recovery", "Limits"] as const;
type Tab = (typeof TABS)[number];

const PERMISSIONS = [
  ["Metadata", "Read", "Required. The App cannot be installed without it."],
  ["Contents", "Read, and Write on a non-default branch only", "Needed to open a pull request. Not used by this page."],
  ["Pull requests", "Write, open only", "Would open a pull request. Would not merge it."],
  ["Checks", "Read", "Would read a check on the same digest."],
  ["Workflows, Administration, Secrets, Members", "None", "Refused. This page does not ask for them."],
] as const;

export function ActionGuardPage() {
  const [desk, setDesk] = useState<Desk>(() => seedDesk());
  const [tab, setTab] = useState<Tab>("Inbox");
  const [note, setNote] = useState("Three synthetic proposals are waiting. The public test does not open a pull request.");
  const [report, setReport] = useState<ReturnType<typeof verifyPackage> | null>(null);

  const selected = desk.actions.find((item) => item.id === desk.selectedId) ?? desk.actions[0];
  const pack = useMemo(() => (selected ? packageForAction(desk, selected.id) : null), [desk, selected]);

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
      setNote("No proposal is waiting in PROPOSED. Open src/receipt.ts, or reload the page.");
      setTab("Inbox");
      return;
    }
    const steps: Command[] = [
      { type: "approve", actionId: proposed.id, approverId: "ada-platform" },
      { type: "check", actionId: proposed.id },
      { type: "stage", actionId: proposed.id },
    ];
    let current = desk;
    const notes: string[] = [];
    for (const command of steps) {
      const out = dispatch(current, command);
      current = out.desk;
      notes.push(out.result.detail ?? command.type);
      if (out.result.ok === false) {
        setDesk({ ...current, selectedId: proposed.id });
        setNote(notes.join(" · "));
        setReport(null);
        setTab("Detail");
        return;
      }
    }
    const done = { ...current, selectedId: proposed.id };
    const evidence = packageForAction(done, proposed.id);
    setDesk(done);
    setReport(evidence ? verifyPackage(evidence) : null);
    setNote("Public test finished MOCK_STAGED on the mock provider. No pull request, merge, or commit. BikramBiswas786/qvitrn was not written.");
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

  return (
    <main className="mx-auto max-w-5xl px-4 pt-20 pb-16 lg:px-8 lg:pt-12">
      <p className="font-mono text-xs tracking-widest text-seal uppercase">{desk.banner}</p>
      <h1 className="mt-2 font-serif text-4xl">Action Guard</h1>
      <p className="mt-2 max-w-2xl text-lg leading-snug text-muted">
        A control desk for one agent-authored change. Policy is deterministic. Approval binds one patch digest. A one-byte change kills the grant.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 border border-ink bg-ink px-3 font-mono text-xs text-paper" onClick={executeTestRun}>
          Run the public test
        </button>
        <a className="inline-flex min-h-11 items-center border border-line px-3 font-mono text-xs" href="/products">Products</a>
        <a className="inline-flex min-h-11 items-center border border-line px-3 font-mono text-xs" href="/start">Lattice onboarding</a>
      </div>
      <div className="mt-4 grid gap-3 border border-ink bg-paper p-4 sm:grid-cols-3">
        <div>
          <p className="font-mono text-xs tracking-widest text-muted uppercase">What a visitor can do</p>
          <p className="mt-1 text-sm">Run the public test. It approves src/receipt.ts, records a matching check, and ends MOCK_STAGED on the mock provider. No pull request, merge, or commit.</p>
        </div>
        <div>
          <p className="font-mono text-xs tracking-widest text-muted uppercase">What this page does not do</p>
          <p className="mt-1 text-sm">It does not open a pull request, merge to main, store a token, or write BikramBiswas786/qvitrn. It is not an audit and not a customer list.</p>
        </div>
        <div>
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Try by hand</p>
          <p className="mt-1 text-sm">Open a proposal. Approve it. Flip one byte. The grant dies. Stage only after the check matches this digest.</p>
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
            <p className="font-mono text-xs tracking-widest text-muted uppercase">Expected controls, not unfinished work</p>
            <p className="mt-2 text-sm">secrets/deploy.pem stays DENIED. No agent and no maintainer can approve a secret file. Remove the secret from the patch and rotate that credential in its secret manager.</p>
            <p className="mt-2 text-sm">.github/workflows/ci.yml stays HELD until the named non-agent maintainer, mina-maintainer, approves that exact digest inside this marked demo. Then it can be mock-checked and MOCK_STAGED. It does not merge.</p>
            <p className="mt-2 text-sm">src/receipt.ts is the safe walkthrough. Run the public test. It ends MOCK_STAGED. No repository is written.</p>
          </div>
          <ul className="mt-4 divide-y divide-line border border-line">
            {desk.actions.map((action) => (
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
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "check", actionId: selected.id, check: { id: "unit", patchDigest: "sha384:other", result: "passed", runner: "mock-ci" } })}>Submit a mismatched test</button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "stage", actionId: selected.id }, "Timeline")}>Mock-stage this digest</button>
          </div>
        </section>
      )}
      {tab === "Policy" && (
        <section className="mt-6">
          <p className="font-serif text-2xl">{desk.policy.id} · version {desk.policy.version}</p>
          <p className="mt-2 font-mono text-xs break-all text-muted">{desk.policy.digest}</p>
          <ul className="mt-4 list-disc pl-5">
            <li>Repositories: {desk.policy.repositories.join(", ")}</li>
            <li>Branches: {desk.policy.branches.join(", ")}</li>
            <li>Max diff: {desk.policy.maxDiffBytes} bytes</li>
            <li>Workflow and deploy paths stay held until {desk.policy.maintainerId}.</li>
            <li>Secret and key paths are denied. The model cannot overrule that.</li>
          </ul>
        </section>
      )}
      {tab === "Registry" && (
        <section className="mt-6">
          <p className="font-serif text-2xl">{desk.agent.id}</p>
          <p className="mt-2 text-muted">Sponsor {desk.agent.sponsorId}. Credential mode: none. No personal access token is stored. The connected GitHub account is not used by this page.</p>
          <p className="mt-4 font-serif text-xl">GitHub App, if you install one yourself</p>
          <p className="mt-2 text-sm text-muted">Install it on a sandbox repository you control. Do not install it on a repository that holds client files. This desk will not call it.</p>
          <div className="mt-3 overflow-x-auto border border-line">
            <table className="w-full text-left text-sm">
              <thead className="font-mono text-xs uppercase"><tr className="border-b border-line"><th className="px-3 py-2">Permission</th><th className="px-3 py-2">If a real App existed</th><th className="px-3 py-2">This page</th></tr></thead>
              <tbody>
                {PERMISSIONS.map((row) => (
                  <tr key={row[0]} className="border-b border-line"><td className="px-3 py-2">{row[0]}</td><td className="px-3 py-2">{row[1]}</td><td className="px-3 py-2">{row[2]}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "kill", on: !desk.kill })}>{desk.kill ? "Clear kill switch" : "Kill switch"}</button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "outage", service: "providerUp", up: !desk.providerUp })}>{desk.providerUp ? "Drop mock provider" : "Restore mock provider"}</button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "outage", service: "identityUp", up: !desk.identityUp })}>{desk.identityUp ? "Hide identity service" : "Restore identity"}</button>
          </div>
          <p className="mt-4 font-mono text-xs text-muted">identity {onOff(desk.identityUp)} · policy {onOff(desk.policyUp)} · provider {onOff(desk.providerUp)} · signer {onOff(desk.signerUp)} · kill {desk.kill ? "on" : "off"}</p>
        </section>
      )}
      {tab === "Timeline" && selected && (
        <ol className="mt-6 border-l border-line pl-4">
          {desk.events.filter((item) => item.actionId === selected.id).map((item) => (
            <li key={item.id} className="mb-4"><p className="font-mono text-xs text-muted">{item.at}</p><p className="font-serif text-xl">{item.kind}</p><p>{item.detail}</p></li>
          ))}
          <li><State name={selected.state} /></li>
        </ol>
      )}
      {tab === "Evidence" && (
        <section className="mt-6">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="min-h-11 border border-ink bg-ink px-3 font-mono text-xs text-paper" onClick={() => pack && setReport(verifyPackage(pack))}>Verify this package</button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={download}>Download JSON</button>
          </div>
          {report && (
            <ul className="mt-4 divide-y divide-line border border-line">
              {Object.entries(report.checks).map(([name, ok]) => (
                <li key={name} className="flex items-center justify-between gap-3 px-3 py-2 font-mono text-xs"><span>{name}</span><span>{name === "external_proof_unavailable" ? "no external proof" : ok ? "passed" : "failed"}</span></li>
              ))}
            </ul>
          )}
          {report && <p className="mt-3 text-sm text-muted">{report.note}</p>}
          {report && report.limits.length > 0 && (
            <ul className="mt-3 list-disc pl-5 text-sm text-muted">{report.limits.map((line) => (<li key={line}>{line}</li>))}</ul>
          )}
          <pre className="mt-4 max-h-80 overflow-auto border border-line bg-surface p-3 font-mono text-xs">{JSON.stringify(pack, null, 2)}</pre>
        </section>
      )}
      {tab === "Recovery" && selected && (
        <section className="mt-6">
          <p className="font-serif text-2xl">Mock revert of a staged record</p>
          <p className="mt-2 max-w-2xl">This tab reverts a MOCK_STAGED record on the mock provider. It is not file-key recovery. File-key recovery for a synthetic sample is the Recovery lab.</p>
          <p className="mt-2 max-w-2xl">{selected.recovery.detail} Current recovery state: {selected.recovery.state}.</p>
          <p className="mt-2 font-mono text-xs"><a className="underline" href="/recovery">Open the Recovery lab</a></p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="min-h-11 border border-ink px-3 font-mono text-xs" onClick={() => run({ type: "recover", actionId: selected.id })}>Open revert pull request</button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "retarget", actionId: selected.id, baseMoved: true })}>Mark base as moved</button>
          </div>
        </section>
      )}
      {tab === "Limits" && (
        <section className="mt-6 max-w-2xl">
          <p className="font-serif text-2xl">Limits of this desk</p>
          <ul className="mt-4 flex flex-col gap-2 text-sm leading-relaxed">
            <li>No live GitHub App, no secrets, no public ledger, no payment. The mock provider never writes to main.</li>
            <li>demo_consistency_tag is recomputed from the package. It is not an authenticity proof, a production signature, or a post-quantum signature.</li>
            <li>A green test is evidence about that test, not proof the code is correct.</li>
            <li>There is no independent security review and no customer commitment. Zero interviews. Zero paid pilots.</li>
            <li>Recovery on this page is a mock revert pull request. It does not undo a deployment.</li>
            <li>Hedera account authorization stays classical. This page does not change that.</li>
          </ul>
        </section>
      )}
    </main>
  );
}

function hint(state: string) {
  if (state === "PROPOSED") return "A sponsor who is not the agent can approve. Approval binds this digest.";
  if (state === "HELD") return "Expected control. A workflow file stays held until mina-maintainer approves this exact digest. The maintainer button is a marked demo impersonation, not a GitHub review.";
  if (state === "DENIED") return "Expected control when the path is a secret. It cannot be approved. Remove the secret from the patch and rotate the credential in its secret manager.";
  if (state === "APPROVED") return "Record the mock tests against this exact digest. A result for a different digest fails.";
  if (state === "CHECKS_PASSED") return "Mock-stage only. The provider will not write to main, open a pull request, or merge.";
  if (state === "MOCK_STAGED") return "The mock provider staged this digest. No pull request, merge, or commit occurred. A revert here is also mock.";
  if (state === "STAGED") return "Staged on the mock provider only. It is not a merge.";
  if (state === "RECOVERED") return "Mock recovery is recorded. External effects are not reversed.";
  if (state === "POSTCONDITION_FAILED") return "The check or the observed digest did not match. This is not a success.";
  if (state === "RECOVERY_BLOCKED") return "Recovery stopped. A human is required. Nothing was force-pushed.";
  return state;
}

function State({ name }: { name: string }) {
  const hot = name === "DENIED" || name === "HELD" || name === "POSTCONDITION_FAILED" || name === "RECOVERY_BLOCKED";
  return <span className={`border px-2 py-1 font-mono text-[10px] tracking-widest uppercase ${hot ? "border-seal text-seal" : "border-ink text-ink"}`}>{name}</span>;
}

function onOff(value: boolean) {
  return value ? "up" : "down";
}
