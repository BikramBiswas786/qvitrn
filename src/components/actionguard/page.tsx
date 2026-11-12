import { useMemo, useState } from "react";
import { dispatch, packageForAction, seedDesk, verifyPackage, type Desk } from "@/lib/actionguard/core.mjs";

const TABS = ["Inbox", "Detail", "Policy", "Registry", "Timeline", "Evidence", "Recovery", "Limits"] as const;
type Tab = (typeof TABS)[number];

export function ActionGuardPage() {
  const [desk, setDesk] = useState<Desk>(() => seedDesk());
  const [tab, setTab] = useState<Tab>("Inbox");
  const [note, setNote] = useState("Three synthetic proposals are waiting. Nothing here touches a live repository.");
  const [report, setReport] = useState<ReturnType<typeof verifyPackage> | null>(null);

  const selected = desk.actions.find((item) => item.id === desk.selectedId) ?? desk.actions[0];

  const pack = useMemo(() => (selected ? packageForAction(desk, selected.id) : null), [desk, selected]);

  function run(command: Parameters<typeof dispatch>[1], nextTab?: Tab) {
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

  return (
    <main className="mx-auto max-w-5xl px-4 pt-20 pb-16 lg:px-8 lg:pt-12">
      <p className="font-mono text-xs tracking-widest text-seal uppercase">{desk.banner}</p>
      <h1 className="mt-2 font-serif text-4xl">Action Guard</h1>
      <p className="mt-2 max-w-2xl text-lg leading-snug text-muted">
        A local control desk for one agent-authored change. Policy is deterministic. The mock provider never writes to main.
      </p>
      <div className="mt-4 grid gap-3 border border-ink bg-paper p-4 sm:grid-cols-3">
        <div>
          <p className="font-mono text-xs tracking-widest text-muted uppercase">What it is</p>
          <p className="mt-1 text-sm">A synthetic desk. One proposal, one policy, one mock provider. You can approve, invalidate, stage, and recover in this tab.</p>
        </div>
        <div>
          <p className="font-mono text-xs tracking-widest text-muted uppercase">What it is not</p>
          <p className="mt-1 text-sm">Not a live repository. Not a customer product. Not audited. Not a market-size claim. No production access.</p>
        </div>
        <div>
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Try next</p>
          <p className="mt-1 text-sm">Open a proposal. Approve it. Flip one byte. The grant dies. Stage only after checks match.</p>
        </div>
      </div>
      <p className="mt-4 border border-line bg-surface px-3 py-2 font-mono text-xs" role="status">
        {note}
      </p>

      <div className="mt-6 flex gap-2 overflow-x-auto">
        {TABS.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setTab(item)}
            className={`min-h-11 shrink-0 border px-3 font-mono text-xs ${tab === item ? "border-ink bg-ink text-paper" : "border-line bg-paper text-ink"}`}
          >
            {item}
          </button>
        ))}
      </div>

      {tab === "Inbox" && (
        <section className="mt-6">
          <ul className="divide-y divide-line border border-line">
            {desk.actions.map((action) => (
              <li key={action.id}>
                <button type="button" onClick={() => choose(action.id)} className="flex w-full items-start justify-between gap-4 px-3 py-3 text-left">
                  <span>
                    <span className="block font-serif text-xl">{action.paths[0]}</span>
                    <span className="font-mono text-xs text-muted">
                      {action.repository} · {action.branch}
                    </span>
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
            <p className="mt-3 font-mono text-xs text-muted">patch digest</p>
            <p className="mt-1 font-mono text-xs break-all">{selected.patchDigest}</p>
            <pre className="mt-4 overflow-x-auto border border-line bg-surface p-3 font-mono text-xs">{selected.patch}</pre>
            <p className="mt-4 font-mono text-xs text-muted">
              base {selected.baseCommit} · rules {selected.decision.ruleIds.join(", ")}
            </p>
            <p className="mt-2">{selected.decision.reasons[0]}</p>
          </div>
          <div className="flex flex-col gap-2">
            <button type="button" className="min-h-11 border border-ink bg-ink px-3 font-mono text-xs text-paper" onClick={() => run({ type: "approve", actionId: selected.id, approverId: "ada-platform" })}>
              Approve as sponsor
            </button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "approve", actionId: selected.id, approverId: "mina-maintainer" })}>
              Approve as maintainer
            </button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "approve", actionId: selected.id, approverId: "agent-ink" })}>
              Try agent self-approval
            </button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "retarget", actionId: selected.id, patch: `${selected.patch} ` }, "Detail")}>
              Flip one byte
            </button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "check", actionId: selected.id })}>
              Record matching tests
            </button>
            <button
              type="button"
              className="min-h-11 border border-line px-3 font-mono text-xs"
              onClick={() =>
                run({
                  type: "check",
                  actionId: selected.id,
                  check: { id: "unit", patchDigest: "sha384:other", result: "passed", runner: "mock-ci" },
                })
              }
            >
              Submit a mismatched test
            </button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "stage", actionId: selected.id }, "Timeline")}>
              Stage on the mock provider
            </button>
          </div>
        </section>
      )}

      {tab === "Policy" && (
        <section className="mt-6">
          <p className="font-serif text-2xl">
            {desk.policy.id} · version {desk.policy.version}
          </p>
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
          <p className="mt-2 text-muted">Sponsor {desk.agent.sponsorId}. Credential mode: none. No personal access token is stored.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "kill", on: !desk.kill })}>
              {desk.kill ? "Clear kill switch" : "Kill switch"}
            </button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "outage", service: "providerUp", up: !desk.providerUp })}>
              {desk.providerUp ? "Drop mock provider" : "Restore mock provider"}
            </button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "outage", service: "identityUp", up: !desk.identityUp })}>
              {desk.identityUp ? "Hide identity service" : "Restore identity"}
            </button>
          </div>
          <p className="mt-4 font-mono text-xs text-muted">
            identity {onOff(desk.identityUp)} · policy {onOff(desk.policyUp)} · provider {onOff(desk.providerUp)} · signer {onOff(desk.signerUp)} · kill {desk.kill ? "on" : "off"}
          </p>
        </section>
      )}

      {tab === "Timeline" && selected && (
        <ol className="mt-6 border-l border-line pl-4">
          {desk.events
            .filter((item) => item.actionId === selected.id)
            .map((item) => (
              <li key={item.id} className="mb-4">
                <p className="font-mono text-xs text-muted">{item.at}</p>
                <p className="font-serif text-xl">{item.kind}</p>
                <p>{item.detail}</p>
              </li>
            ))}
          <li>
            <State name={selected.state} />
          </li>
        </ol>
      )}

      {tab === "Evidence" && (
        <section className="mt-6">
          <button
            type="button"
            className="min-h-11 border border-ink bg-ink px-3 font-mono text-xs text-paper"
            onClick={() => pack && setReport(verifyPackage(pack))}
          >
            Verify this package
          </button>
          {report && (
            <ul className="mt-4 divide-y divide-line border border-line">
              {Object.entries(report.checks).map(([name, ok]) => (
                <li key={name} className="flex items-center justify-between px-3 py-2 font-mono text-xs">
                  <span>{name}</span>
                  <span>{ok ? "passed" : "unavailable or failed"}</span>
                </li>
              ))}
            </ul>
          )}
          {report && <p className="mt-3 text-sm text-muted">{report.note}</p>}
          <pre className="mt-4 max-h-80 overflow-auto border border-line bg-surface p-3 font-mono text-xs">{JSON.stringify(pack, null, 2)}</pre>
        </section>
      )}

      {tab === "Recovery" && selected && (
        <section className="mt-6">
          <p className="font-serif text-2xl">Revert pull request only</p>
          <p className="mt-2 max-w-2xl">
            {selected.recovery.detail} Current recovery state: {selected.recovery.state}.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="min-h-11 border border-ink px-3 font-mono text-xs" onClick={() => run({ type: "recover", actionId: selected.id })}>
              Open revert pull request
            </button>
            <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => run({ type: "retarget", actionId: selected.id, baseMoved: true })}>
              Mark base as moved
            </button>
          </div>
        </section>
      )}

      {tab === "Limits" && (
        <section className="mt-6 max-w-2xl">
          <p className="font-serif text-2xl">Limits of this desk</p>
          <ul className="mt-4 flex flex-col gap-2 text-sm leading-relaxed">
            <li>No live GitHub App, no secrets, no public ledger, no payment. The mock provider never writes to main.</li>
            <li>The local signature is a test marker, not a production signature and not a post-quantum signature.</li>
            <li>A green test is evidence about that test, not proof the code is correct.</li>
            <li>There is no independent security review and no customer commitment.</li>
            <li>Recovery on this page is a mock revert pull request. It does not undo a deployment. Recovery Readiness as a separate product is not authorized.</li>
            <li>This page is ready to show the control idea. It is not ready for a corporate pilot of live client files, and it is not an investment valuation.</li>
          </ul>
        </section>
      )}
    </main>
  );
}

function State({ name }: { name: string }) {
  const hot = name === "DENIED" || name === "HELD" || name === "POSTCONDITION_FAILED" || name === "RECOVERY_BLOCKED";
  return (
    <span className={`border px-2 py-1 font-mono text-[10px] tracking-widest uppercase ${hot ? "border-seal text-seal" : "border-ink text-ink"}`}>
      {name}
    </span>
  );
}

function onOff(value: boolean) {
  return value ? "up" : "down";
}
