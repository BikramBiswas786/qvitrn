import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { LiveRepository } from "@/components/actionguard/live";
import { DeskLogin } from "@/components/actionguard/desk-login";
import { OPEN_KEY, PENDING_KEY, createDesk, readDesk, unlockDesk, writeDesk } from "@/lib/actionguard/gate.mjs";
import { approveReview, rememberEvidence, toCsv, toMarkdown, toWordHtml } from "@/lib/actionguard/lead.mjs";
import { runFourModels } from "@/lib/actionguard/four-models.mjs";

const btn = "min-h-11 border border-ink px-3 font-mono text-xs";

type OpenSession = { deskId: string; key: string };

function asSession(deskId: unknown, key: unknown): OpenSession | null {
  if (typeof deskId !== "string" || typeof key !== "string" || !deskId || !key) return null;
  return { deskId, key };
}

function textOf(value: unknown, fallback: string) {
  return typeof value === "string" && value ? value : fallback;
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function RepositoryDeskPage() {
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState("This page stays empty until a repository passphrase opens it.");
  const [busy, setBusy] = useState("");
  const [session, setSession] = useState<{ deskId: string; key: string } | null>(null);
  const [box, setBox] = useState<any>(null);

  useEffect(() => {
    let cancel = false;
    async function boot() {
      try {
        const pendingRaw = sessionStorage.getItem(PENDING_KEY);
        if (pendingRaw) {
          sessionStorage.removeItem(PENDING_KEY);
          const pending = JSON.parse(pendingRaw) as { repo?: string; password?: string; mode?: string };
          const result = pending.mode === "create"
            ? await createDesk(localStorage, pending.repo || "", pending.password || "")
            : await unlockDesk(localStorage, pending.repo || "", pending.password || "");
          if (cancel) return;
          if (!result.ok) {
            setNote(textOf(result.detail, "Could not open this desk."));
            return;
          }
          const next = asSession(result.deskId, result.key);
          if (!next) {
            setNote("Could not open this desk.");
            return;
          }
          sessionStorage.setItem(OPEN_KEY, JSON.stringify(next));
          setSession(next);
          setBox(result.box);
          setNote(textOf(result.detail, `${next.deskId} is open in this tab.`));
          return;
        }
        const openRaw = sessionStorage.getItem(OPEN_KEY);
        if (!openRaw) return;
        const open = JSON.parse(openRaw) as { deskId?: string; key?: string };
        const restored = asSession(open?.deskId, open?.key);
        if (!restored) {
          sessionStorage.removeItem(OPEN_KEY);
          return;
        }
        const loaded = await readDesk(localStorage, restored.deskId, restored.key);
        if (cancel) return;
        if (!loaded.ok) {
          sessionStorage.removeItem(OPEN_KEY);
          setNote(textOf(loaded.detail, "Enter the passphrase again."));
          return;
        }
        setSession(restored);
        setBox(loaded.box);
        setNote(`${restored.deskId} is open in this tab. Another repository cannot read it.`);
      } catch {
        if (!cancel) setNote("This desk could not be opened. Enter the repository and passphrase again.");
      } finally {
        if (!cancel) setReady(true);
      }
    }
    void boot();
    return () => {
      cancel = true;
    };
  }, []);

  async function submit(repo: string, password: string, mode: "open" | "create") {
    setBusy(mode);
    const result = mode === "create" ? await createDesk(localStorage, repo, password) : await unlockDesk(localStorage, repo, password);
    if (!result.ok) {
      setNote(textOf(result.detail, "Could not open this desk."));
      setBusy("");
      return;
    }
    const next = asSession(result.deskId, result.key);
    if (!next) {
      setNote("Could not open this desk.");
      setBusy("");
      return;
    }
    sessionStorage.setItem(OPEN_KEY, JSON.stringify(next));
    setSession(next);
    setBox(result.box);
    setNote(textOf(result.detail, `${next.deskId} is open in this tab.`));
    setBusy("");
  }

  function lock() {
    sessionStorage.removeItem(OPEN_KEY);
    setSession(null);
    setBox(null);
    setNote("Desk locked in this tab. The sealed copy stays on this browser and cannot be read without the passphrase.");
  }

  async function approve(id: string) {
    if (!box || !session) return;
    setBusy(id);
    const out = approveReview(box, id, session.deskId);
    if (out.ok) {
      const saved = await writeDesk(localStorage, session.deskId, session.key, box);
      if (!saved.ok) {
        setNote(textOf(saved.detail, "The seal was not stored."));
        setBusy("");
        return;
      }
    }
    setBox({ ...box });
    setNote(textOf(out.detail, "Done."));
    setBusy("");
  }

  async function fileEvidence(evidence: { patchDigest?: string }) {
    if (!box || !session) return;
    const filed = rememberEvidence(box, evidence);
    if (!filed.ok || filed.duplicate) {
      setNote(textOf(filed.detail, "Nothing new was filed."));
      return;
    }
    const saved = await writeDesk(localStorage, session.deskId, session.key, box);
    setBox({ ...box });
    setNote(textOf(saved.ok ? filed.detail : saved.detail, "Filed on this desk."));
  }

  const waiting = box?.reviews?.filter((row: { status: string }) => row.status === "HELD").length ?? 0;
  const fileName = session?.deskId?.replaceAll("/", "-") || "desk";

  return (
    <main className="mx-auto max-w-5xl px-4 pt-20 pb-16 lg:px-8 lg:pt-12">
      <p className="font-mono text-xs tracking-widest text-seal uppercase">Repository desk</p>
      <h1 className="mt-2 font-serif text-4xl">{session ? session.deskId : "A separate page for one repository."}</h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed">
        <Link to="/action-guard" className="underline">Formal Action Guard page</Link>
        {" "}stays public. This page does not. Notices, approvals, and the GitHub connection belong to the repository that was opened. Category-5 seal: ML-DSA-87 and SLH-DSA-SHA2-256f. Not a merge.
      </p>
      {!ready ? <p className="mt-6 font-mono text-xs">Checking this tab…</p> : null}
      {ready && !box ? <DeskLogin onSubmit={submit} note={note} busy={busy} /> : null}
      {box && session ? (
        <section className="mt-6" data-testid="repository-desk">
          <div className="flex flex-wrap items-center justify-between gap-3 border border-ink bg-paper p-4">
            <p className="font-mono text-xs" role="status">{note}</p>
            <button type="button" className={btn} onClick={lock} data-testid="desk-lock">Lock this desk</button>
          </div>
          <p className="mt-3 font-mono text-xs text-muted">
            {session.deskId}. Waiting: {waiting}. Sealed receipts: {box.archive.length}. Other repositories: not readable from here.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={() => download(`action-guard-${fileName}.md`, toMarkdown(box), "text/markdown")}>Download Markdown</button>
            <button type="button" className={btn} onClick={() => download(`action-guard-${fileName}.csv`, toCsv(box), "text/csv")}>Download CSV</button>
            <button type="button" className={btn} onClick={() => download(`action-guard-${fileName}.doc`, toWordHtml(box), "application/msword")}>Download Word</button>
          </div>
          <h2 className="mt-6 font-serif text-2xl">Notices on {session.deskId}</h2>
          {box.notices.length === 0 ? (
            <p className="mt-2 text-sm">Nothing is waiting.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line border border-line">
              {box.notices.map((item: { id: string; decision: string; path: string; ref: string; detail: string }) => (
                <li key={item.id} className="px-3 py-2">
                  <p className="font-mono text-xs text-seal">{item.decision} · {item.ref}</p>
                  <p className="font-serif text-lg">{item.path}</p>
                  <p className="text-sm">{item.detail}</p>
                </li>
              ))}
            </ul>
          )}
          <h2 className="mt-6 font-serif text-2xl">Pull requests, merges, commits</h2>
          <ul className="mt-2 divide-y divide-line border border-line">
            {box.reviews.map((row: any) => (
              <li key={row.id} className="px-3 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-serif text-xl">{row.paths.join(", ")}</p>
                    <p className="font-mono text-xs text-muted">{row.kind} {row.ref} · {row.author} · {row.repository}</p>
                  </div>
                  <span className={`font-mono text-xs ${row.status === "APPROVED" ? "text-ink" : "text-seal"}`}>{row.status}</span>
                </div>
                <p className="mt-2 text-sm">{row.analysis}</p>
                {row.canApprove && row.status !== "APPROVED" ? (
                  <button type="button" className={`${btn} mt-3 bg-ink text-paper`} disabled={busy === row.id} onClick={() => void approve(row.id)}>
                    {busy === row.id ? "Sealing…" : "Approve this digest"}
                  </button>
                ) : (
                  <p className="mt-2 font-mono text-xs text-muted">{row.canApprove ? "Sealed on this desk. Not a merge." : "No approve button. This path is refused."}</p>
                )}
              </li>
            ))}
          </ul>
          <LiveRepository deskId={session.deskId} onEvidence={(evidence) => void fileEvidence(evidence)} />
          <FourModelsSection />
        </section>
      ) : null}
    </main>
  );
}

function FourModelsSection() {
  const [runs, setRuns] = useState<any>(null);
  useEffect(() => {
    try {
      setRuns(runFourModels());
    } catch {
      setRuns(null);
    }
  }, []);
  if (!runs) return null;
  return (
    <section className="mt-8 border border-ink bg-paper p-4">
      <p className="font-mono text-xs tracking-widest text-seal uppercase">Four models · category-5</p>
      <h2 className="mt-1 font-serif text-2xl">Classic, New, Both, Hybrid. On this desk only.</h2>
      <p className="mt-2 text-sm">
        New is a local ML-DSA-87 + SLH-DSA-SHA2-256f pair. Classic is not submitted from this page (no invented transaction). Both and Hybrid do not pass until a real classic seal exists for the same digest. Held approvals stay on this desk.
      </p>
      <ul className="mt-4 divide-y divide-line border border-line">
        {runs.runs.map((run: any) => (
          <li key={run.subject.path} className="px-3 py-3">
            <p className="font-serif text-lg">{run.subject.path}</p>
            <p className="font-mono text-xs text-muted">{run.subject.decision} · {run.subject.digest.slice(0, 16)}…</p>
            <dl className="mt-2 grid gap-1 font-mono text-xs sm:grid-cols-2">
              <div><dt className="text-muted">Classic</dt><dd>{run.models.classic.detail}</dd></div>
              <div><dt className="text-muted">New</dt><dd>{run.models.new.ok ? "Verifies locally" : run.models.new.detail}</dd></div>
              <div><dt className="text-muted">Both</dt><dd>{run.models.both.detail}</dd></div>
              <div><dt className="text-muted">Hybrid</dt><dd>{run.models.hybrid.detail}</dd></div>
            </dl>
          </li>
        ))}
      </ul>
    </section>
  );
}
