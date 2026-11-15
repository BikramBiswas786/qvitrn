import { useEffect, useState } from "react";
import { approveReview, normalizeDesk, openLead, saveLead, toCsv, toMarkdown, toWordHtml } from "@/lib/actionguard/lead.mjs";

const btn = "min-h-11 border border-ink px-3 font-mono text-xs";
const field = "mt-1 min-h-11 w-full border border-line bg-paper px-2 font-mono text-xs";

function deskFromHash() {
  if (typeof window === "undefined") return "";
  const raw = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("desk") ?? "";
  return normalizeDesk(raw);
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function LeadDesk() {
  const [name, setName] = useState("");
  const [deskId, setDeskId] = useState("");
  const [box, setBox] = useState<any>(null);
  const [note, setNote] = useState("Open your desk. Another name does not see these rows.");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    const fromHash = deskFromHash();
    if (fromHash && fromHash !== "this-browser") {
      setName(fromHash);
      const next = openLead(window.localStorage, fromHash);
      setDeskId(next.deskId);
      setBox(next);
    }
  }, []);

  function open(nextName: string) {
    const id = normalizeDesk(nextName);
    const next = openLead(window.localStorage, id);
    setDeskId(next.deskId);
    setBox(next);
    setName(next.deskId);
    const url = new URL(window.location.href);
    url.hash = `desk=${next.deskId}`;
    window.history.replaceState(null, "", url);
    setNote(`Desk ${next.deskId} is open in this browser only. The link names the desk. It does not carry the rows.`);
  }

  function approve(id: string) {
    if (!box) return;
    setBusy(id);
    window.setTimeout(() => {
      const out = approveReview(box, id, deskId);
      if (out.ok) saveLead(window.localStorage, box);
      setBox({ ...box });
      setNote(out.detail);
      setBusy("");
    }, 20);
  }

  const waiting = box?.reviews?.filter((row: { status: string }) => row.status === "HELD").length ?? 0;

  return (
    <section className="mt-6 border border-ink bg-paper p-4" data-testid="lead-desk">
      <p className="font-mono text-xs tracking-widest text-seal uppercase">Lead desk</p>
      <h2 className="mt-1 font-serif text-3xl">Your page. Your notices. Your seal.</h2>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed">
        A team lead opens one desk. Waiting pull requests and commits are analysed here. Denied paths cannot be approved, and an agent cannot approve itself. An approval is sealed with ML-DSA-87 and SLH-DSA-SHA2-256f and stays on this desk. Download it as Markdown, CSV, or a Word file. Another desk name does not see these rows.
      </p>
      <form
        className="mt-4 flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          open(name);
        }}
      >
        <label className="min-w-48 flex-1 font-mono text-xs">
          Desk name
          <input className={field} value={name} onChange={(event) => setName(event.target.value)} placeholder="northwind-lead" data-testid="lead-desk-name" />
        </label>
        <button type="submit" className={`${btn} bg-ink text-paper`} data-testid="lead-open">
          Open this desk
        </button>
      </form>
      <p className="mt-2 font-mono text-xs" role="status">{note}</p>
      {box && (
        <>
          <p className="mt-3 font-mono text-xs text-muted">
            Desk {deskId}. Waiting: {waiting}. Sealed receipts: {box.archive.length}. Other desks: not readable from here.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={() => download(`action-guard-${deskId}.md`, toMarkdown(box), "text/markdown")}>Download Markdown</button>
            <button type="button" className={btn} onClick={() => download(`action-guard-${deskId}.csv`, toCsv(box), "text/csv")}>Download CSV</button>
            <button type="button" className={btn} onClick={() => download(`action-guard-${deskId}.doc`, toWordHtml(box), "application/msword")}>Download Word</button>
          </div>
          <h3 className="mt-5 font-serif text-2xl">Notices on this desk</h3>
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
          <h3 className="mt-5 font-serif text-2xl">Pull requests, merges, commits</h3>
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
                  <button type="button" className={`${btn} mt-3 bg-ink text-paper`} disabled={busy === row.id} onClick={() => approve(row.id)}>
                    {busy === row.id ? "Sealing…" : "Approve this digest"}
                  </button>
                ) : (
                  <p className="mt-2 font-mono text-xs text-muted">{row.canApprove ? "Sealed on this desk. Not a merge." : "No approve button. This path is refused."}</p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
