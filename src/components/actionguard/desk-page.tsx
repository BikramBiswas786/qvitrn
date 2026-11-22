import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import type { ComponentType } from "react";
import { DeskLogin } from "@/components/actionguard/desk-login";
import { createDesk, unlockDesk, writeDesk } from "@/lib/actionguard/gate.mjs";
import { openKey, pendingKey, clearOpenDesk } from "@/lib/actionguard/seats/storage.mjs";
import type { SeatChain as RailChain } from "@/lib/seats/route";
import { approveReview, rememberEvidence, toCsv, toMarkdown, toWordHtml } from "@/lib/actionguard/lead.mjs";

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

type ReviewRow = {
  id: string;
  paths: string[];
  kind: string;
  ref: string;
  author: string;
  repository: string;
  status: string;
  analysis: string;
  canApprove?: boolean;
  sample?: boolean;
};
type DeskBox = {
  reviews: ReviewRow[];
  notices: { id: string; decision: string; path: string; ref: string; detail: string; sample?: boolean }[];
  archive: unknown[];
};

const SAMPLE_IDS = new Set(["pr-rules", "pr-ci", "commit-secret", "pr-invoice", "pr-release"]);

function isSample(row: { id?: string; sample?: boolean }) {
  return row.sample === true || SAMPLE_IDS.has(String(row.id || "").replace(/^notice-/, ""));
}

export type LiveDesk = ComponentType<{ deskId?: string; onEvidence?: (evidence: { patchDigest?: string }) => void }>;

/** Shared desk chrome. The chain-specific `Live` panel is passed in by that seat's route, so this file imports no chain client. */
export function RepositoryDeskPage({ chain, Live }: { chain: RailChain; Live: LiveDesk }) {
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState("This page stays empty until a repository passphrase opens it.");
  const [busy, setBusy] = useState("");
  const [session, setSession] = useState<{ deskId: string; key: string } | null>(null);
  const [box, setBox] = useState<DeskBox | null>(null);

  useEffect(() => {
    let cancel = false;
    async function boot() {
      try {
        const pendingRaw = sessionStorage.getItem(pendingKey(chain));
        if (pendingRaw) {
          sessionStorage.removeItem(pendingKey(chain));
          const pending = JSON.parse(pendingRaw) as { repo?: string; password?: string; mode?: string };
          const result = pending.mode === "create"
            ? await createDesk(localStorage, pending.repo || "", pending.password || "", chain)
            : await unlockDesk(localStorage, pending.repo || "", pending.password || "", chain);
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
          sessionStorage.setItem(openKey(chain), JSON.stringify({ deskId: next.deskId, chain }));
          setSession(next);
          setBox(result.box);
          setNote(textOf(result.detail, `${next.deskId} is open in this tab. The key is held in memory only.`));
          return;
        }
        const openRaw = sessionStorage.getItem(openKey(chain));
        if (!openRaw) return;
        const open = JSON.parse(openRaw) as { deskId?: string };
        if (!open?.deskId) {
          sessionStorage.removeItem(openKey(chain));
          return;
        }
        // Key is not stored. Require passphrase re-entry on reload.
        setNote(`${open.deskId} was open. Enter the passphrase again to resume.`);
        // Optionally prefill, but for now just note.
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
  }, [chain]);

  async function submit(repo: string, password: string, mode: "open" | "create") {
    setBusy(mode);
    const result = mode === "create" ? await createDesk(localStorage, repo, password, chain) : await unlockDesk(localStorage, repo, password, chain);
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
    sessionStorage.setItem(openKey(chain), JSON.stringify({ deskId: next.deskId, chain }));
    setSession(next);
    setBox(result.box);
    setNote(textOf(result.detail, `${next.deskId} is open in this tab. The key is held in memory only.`));
    setBusy("");
  }

  function lock() {
    clearOpenDesk(sessionStorage, chain);
    setSession(null);
    setBox(null);
    setNote("Desk locked in this tab. The sealed copy stays on this browser and cannot be read without the passphrase.");
  }

  async function approve(id: string) {
    if (!box || !session) return;
    setBusy(id);
    const out = approveReview(box, id, session.deskId);
    if (out.ok) {
      const saved = await writeDesk(localStorage, session.deskId, session.key, box, chain);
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
    const saved = await writeDesk(localStorage, session.deskId, session.key, box, chain);
    setBox({ ...box });
    setNote(textOf(saved.ok ? filed.detail : saved.detail, "Filed on this desk."));
  }

  const waiting = box?.reviews?.filter((row) => row.status === "HELD" && !isSample(row)).length ?? 0;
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
          {box.notices.filter((item) => !isSample(item)).length === 0 ? (
            <p className="mt-2 text-sm">Nothing from this repository is waiting. Connect GitHub and analyze before treating a row as live.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line border border-line">
              {box.notices.filter((item) => !isSample(item)).map((item) => (
                <li key={item.id} className="px-3 py-2">
                  <p className="font-mono text-xs text-seal">{item.decision} · {item.ref}</p>
                  <p className="font-serif text-lg">{item.path}</p>
                  <p className="text-sm">{item.detail}</p>
                </li>
              ))}
            </ul>
          )}
          <h2 className="mt-6 font-serif text-2xl">Pull requests, merges, commits</h2>
          {box.reviews.filter((row) => !isSample(row)).length === 0 ? (
            <p className="mt-2 text-sm" data-testid="desk-live-empty">No live reading yet. These are not pull requests on {session.deskId}.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line border border-line">
              {box.reviews.filter((row) => !isSample(row)).map((row) => (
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
          )}
          <details className="mt-4 border border-line p-3" data-testid="desk-sample">
            <summary className="cursor-pointer font-mono text-xs">Sample, not this repository. Five walkthrough rows. They are not pull requests on {session.deskId}.</summary>
            <ul className="mt-2 divide-y divide-line border border-line">
              {box.reviews.filter((row) => isSample(row)).map((row) => (
                <li key={row.id} className="px-3 py-3">
                  <p className="font-mono text-xs text-muted">Sample, not this repository</p>
                  <p className="font-serif text-xl">{row.paths.join(", ")}</p>
                  <p className="font-mono text-xs text-muted">{row.kind} {row.ref} · {row.status}</p>
                  <p className="mt-2 text-sm">{row.analysis}</p>
                </li>
              ))}
            </ul>
          </details>
          <Live deskId={session.deskId} onEvidence={(evidence) => void fileEvidence(evidence)} />
        </section>
      ) : null}
    </main>
  );
}
