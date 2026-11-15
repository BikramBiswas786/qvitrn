import { useEffect, useState } from "react";
import { DeskNotices, publishDeskNotice } from "@/components/actionguard/desk-notices";
import { noticeId } from "@/lib/actionguard/notices.mjs";

type Repo = { owner: string; name: string; visibility: "public" | "private"; defaultBranch: string };
type Branch = { name: string; sha: string };
type Pull = { number: number; title: string; draft: boolean; baseRef: string; baseSha: string; headRef: string; headSha: string };
type Evidence = {
  decision: string;
  explanation: string;
  owner: string;
  repository: string;
  visibility: string;
  pullRequestNumber: number | null;
  baseCommitSha: string;
  headCommitSha: string;
  patchDigest: string;
  policyId: string;
  policyVersion: string;
  reasonCodes: string[];
  files: { path: string; kind: string; status: string; contentOmitted: boolean }[];
  frostStatus: string;
  mlDsa87Status: string;
  slhDsaStatus: string;
  trustRootFingerprint: string | null;
  postcondition: { url?: string; id?: number } | null;
  providerState?: string;
  chainAnchor?: {
    topicId: string;
    sequence: string;
    transactionId: string;
    transactionUrl: string;
    mirrorUrl: string;
    evidenceDigest: string;
    patchDigest: string;
    baseCommit: string;
    headCommit: string;
    decision: string;
    createdAt: string;
  };
  previous?: { decision: string; reasonCodes: string[]; patchDigest: string; headCommitSha: string };
  limits: string[];
};

type Status = {
  connected: boolean;
  account: string;
  encryptedCookie: boolean;
  tokenStorage: string;
  detail: string;
  permissions: string[];
};

const btn = "min-h-11 border border-ink px-3 font-mono text-xs";
const field = "mt-1 min-h-11 w-full border border-line bg-paper px-2 font-mono text-xs";

async function post(body: unknown) {
  const response = await fetch("/api/action-guard", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json()) as { ok?: boolean; detail?: string } & Record<string, unknown>;
  if (!response.ok || payload.ok === false) throw new Error(payload.detail || `HTTP ${response.status}`);
  return payload;
}

function noteHeld(account: string, item: Evidence) {
  if (item.decision !== "HELD") return;
  for (const file of item.files.filter((entry) => entry.kind === "workflow")) {
    publishDeskNotice(account, {
      id: noticeId("github", `${item.owner}/${item.repository}`, file.path, item.patchDigest),
      at: new Date().toISOString(),
      decision: "HELD",
      path: file.path,
      repository: `${item.owner}/${item.repository}`,
      branch: item.headCommitSha,
      digest: item.patchDigest,
      where: account ? `github:${account}` : "this browser",
      detail: "Held for you on this desk. Another GitHub account does not see this notice. It is not an approval.",
    });
  }
}

export function LiveRepository({ deskId = "", onEvidence }: { deskId?: string; onEvidence?: (evidence: Evidence) => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [note, setNote] = useState(deskId ? "This repository desk has no GitHub connection yet." : "Open a repository desk before connecting GitHub.");
  const [repos, setRepos] = useState<Repo[]>([]);
  const [repoId, setRepoId] = useState("");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [pulls, setPulls] = useState<Pull[]>([]);
  const [base, setBase] = useState("main");
  const [head, setHead] = useState("");
  const [pullNumber, setPullNumber] = useState("");
  const [publicOwner, setPublicOwner] = useState("");
  const [publicRepo, setPublicRepo] = useState("");
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [archive, setArchive] = useState<{ decision: string; repository: string; sequence: string; headCommit: string }[]>([]);
  const [archiveNote, setArchiveNote] = useState("Nothing loaded yet. The archive is for this repository desk, not a shared list.");
  const [busy, setBusy] = useState("");

  const selected = repos.find((item) => `${item.owner}/${item.name}` === repoId) ?? null;

  async function call(body: Record<string, unknown>) {
    return post({ deskId, ...body });
  }

  useEffect(() => {
    if (!deskId) return;
    call({ op: "status" })
      .then((body) => setStatus(body as Status))
      .catch((error: Error) => setNote(error.message));
    // deskId is the only input. call closes over it for this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deskId]);

  async function run(label: string, work: () => Promise<void>) {
    setBusy(label);
    try {
      await work();
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Request refused.");
    } finally {
      setBusy("");
    }
  }

  async function connect() {
    await run("connect", async () => {
      const body = await call({ op: "connect-start" });
      const form = document.createElement("form");
      form.method = "POST";
      form.action = String(body.action);
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "manifest";
      input.value = JSON.stringify(body.manifest);
      form.appendChild(input);
      document.body.appendChild(form);
      form.submit();
    });
  }

  async function loadRepos() {
    await run("repos", async () => {
      const body = await call({ op: "repos" });
      const list = (body.repositories as Repo[]) ?? [];
      setRepos(list);
      setNote(list.length ? `${list.length} repositories this installation can see.` : "The installation has no repositories yet.");
    });
  }

  async function chooseRepo(id: string) {
    setRepoId(id);
    setEvidence(null);
    setPullNumber("");
    const [owner, name] = id.split("/");
    if (!owner || !name) return;
    await run("refs", async () => {
      const [branchBody, pullBody] = await Promise.all([
        call({ op: "branches", owner, repo: name }),
        call({ op: "pulls", owner, repo: name }),
      ]);
      const nextBranches = (branchBody.branches as Branch[]) ?? [];
      const nextPulls = (pullBody.pulls as Pull[]) ?? [];
      setBranches(nextBranches);
      setPulls(nextPulls);
      const repo = repos.find((item) => item.owner === owner && item.name === name);
      setBase(repo?.defaultBranch || nextBranches[0]?.name || "");
      setHead(nextBranches.find((item) => item.name !== (repo?.defaultBranch || ""))?.name || nextBranches[0]?.name || "");
    });
  }

  function choosePull(number: string) {
    setPullNumber(number);
    const pull = pulls.find((item) => String(item.number) === number);
    if (!pull) return;
    setBase(pull.baseRef);
    setHead(pull.headRef);
    setEvidence(null);
  }

  function target() {
    const [owner, repo] = repoId.split("/");
    return {
      owner,
      repo,
      base,
      head,
      pullNumber: pullNumber ? Number(pullNumber) : null,
      previous: evidence,
    };
  }

  async function evaluateConnected() {
    await run("evaluate", async () => {
      const body = await call({ op: "evaluate", ...target() });
      const next = body.evidence as Evidence;
      setEvidence(next);
      onEvidence?.(next);
      noteHeld(status?.account || "", next);
      setNote("Read-only evaluation finished. No check was published.");
    });
  }

  async function evaluatePublic() {
    await run("public", async () => {
      const body = await call({
        op: "evaluate-public",
        owner: publicOwner.trim(),
        repo: publicRepo.trim(),
        base: base || "main",
        head,
        previous: evidence,
      });
      const next = body.evidence as Evidence;
      setEvidence(next);
      onEvidence?.(next);
      noteHeld("", next);
      setNote("Public read finished. No token was used. No check was published.");
    });
  }

  async function publish() {
    await run("publish", async () => {
      const body = await call({ op: "publish-check", ...target(), previous: null });
      setEvidence(body.evidence as Evidence);
      setNote("GitHub check published. Nothing was merged or deployed.");
    });
  }

  async function anchor() {
    await run("anchor", async () => {
      const connected = Boolean(status?.connected && selected);
      const body = await call(connected
        ? { op: "anchor-evidence", ...target(), previous: null }
        : { op: "anchor-public", owner: publicOwner.trim(), repo: publicRepo.trim(), base: base || "main", head, pullNumber: null });
      setEvidence(body.evidence as Evidence);
      setNote("Classic-style commitment written to Hedera. New stays local. No source or secret text was written.");
    });
  }

  async function loadArchive() {
    await run("archive", async () => {
      const body = status?.connected
        ? await call({ op: "archive", owner: selected?.owner, repo: selected?.name })
        : await call({ op: "archive-public", owner: publicOwner.trim(), repo: publicRepo.trim() });
      const rows = (body.records ?? []) as { decision: string; repository: string; sequence: string; headCommit: string }[];
      setArchive(rows);
      setArchiveNote(String(body.capacity || body.quantum || "Loaded."));
    });
  }

  function download() {
    if (!evidence) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(evidence, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `action-guard-${evidence.repository || "evidence"}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="mt-6 border border-ink bg-paper p-4" data-testid="action-guard-live">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">This desk only</p>
      <h2 className="mt-1 font-serif text-2xl">GitHub for {deskId || "this repository"}. Read-only until you publish a check.</h2>
      <p className="mt-2 text-sm">
        The connection is sealed to this repository desk. Another desk, and the public Action Guard page, do not see the account. Public and private repositories both work after you connect here. Workflow files are read through contents, not a workflows permission. A check is published only when you ask. Provider: {status?.connected ? "GitHub" : "none"}. Account: {status?.connected ? status.account || "connected" : "not connected on this desk"}. Mode: read-only
        {evidence?.providerState === "GITHUB_CHECKED" ? ", check published" : ""}. External writes:{" "}
        {evidence?.providerState === "GITHUB_CHECKED" ? "one check run" : "disabled"}. Automatic merge: off. Automatic deployment: off.
      </p>
      <p className="mt-2 text-sm" data-testid="action-guard-live-note">{note}</p>
      {busy ? <p className="mt-1 font-mono text-xs text-seal">Working: {busy}</p> : null}
      {status && !status.encryptedCookie && (
        <p className="mt-2 text-sm">
          This deployment has no ACTION_GUARD_COOKIE_KEY. The installation token sits in an httpOnly cookie and is not encrypted. Set that variable before anyone else uses this site. Tokens are not written into the page.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={`${btn} bg-ink text-paper`} disabled={!!busy} onClick={connect} data-testid="action-guard-connect">
          {busy === "connect" ? "Opening GitHub…" : "Connect GitHub"}
        </button>
        <button type="button" className={btn} disabled={!!busy || !status?.connected} onClick={loadRepos}>
          Load repositories
        </button>
        <button
          type="button"
          className={btn}
          disabled={!!busy || !status?.connected}
          onClick={() => run("disconnect", async () => {
            await call({ op: "disconnect" });
            setStatus((current) => (current ? { ...current, connected: false, account: "" } : current));
            setRepos([]);
            setEvidence(null);
            setNote("Disconnected in this browser.");
          })}
        >
          Disconnect
        </button>
      </div>
      <p className="mt-2 font-mono text-xs text-muted">
        Permissions requested: contents read (workflow files included), pull requests read, checks write, metadata read. Secrets: none. Administration: none. Deployments: none.
      </p>
      {status?.connected && status.account ? <DeskNotices account={status.account} /> : null}
      {!!repos.length && (
        <label className="mt-3 block font-mono text-xs">
          Repository
          <select className={field} value={repoId} onChange={(event) => chooseRepo(event.target.value)} data-testid="action-guard-repo">
            <option value="">Select a repository</option>
            {repos.map((item) => (
              <option key={`${item.owner}/${item.name}`} value={`${item.owner}/${item.name}`}>
                {item.owner}/{item.name} · {item.visibility}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected && (
        <p className="mt-2 text-sm" data-testid="action-guard-target">
          Provider: GitHub. Repository: {selected.owner}/{selected.name}. Visibility: {selected.visibility === "private" ? "Private" : "Public"}. Base: {base || "not chosen"}. Head: {head || "not chosen"}.
        </p>
      )}
      {!!branches.length && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="font-mono text-xs">
            Base branch
            <select className={field} value={base} onChange={(event) => { setBase(event.target.value); setEvidence(null); }}>
              {branches.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
            </select>
          </label>
          <label className="font-mono text-xs">
            Head branch
            <select className={field} value={head} onChange={(event) => { setHead(event.target.value); setEvidence(null); }}>
              {branches.map((item) => <option key={`h-${item.name}`} value={item.name}>{item.name}</option>)}
            </select>
          </label>
        </div>
      )}
      {!!pulls.length && (
        <label className="mt-3 block font-mono text-xs">
          Open pull request
          <select className={field} value={pullNumber} onChange={(event) => choosePull(event.target.value)} data-testid="action-guard-pr">
            <option value="">None — use the branches above</option>
            {pulls.map((item) => (
              <option key={item.number} value={item.number}>#{item.number} {item.draft ? "(draft) " : ""}{item.title}</option>
            ))}
          </select>
        </label>
      )}
      <div className="mt-4 grid gap-2 border border-line p-3">
        <p className="font-mono text-xs text-muted">Public repository, no token. Type the owner and name yourself. Nothing here is shared with another desk.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="font-mono text-xs">Owner<input className={field} value={publicOwner} onChange={(event) => setPublicOwner(event.target.value)} /></label>
          <label className="font-mono text-xs">Repository<input className={field} value={publicRepo} onChange={(event) => setPublicRepo(event.target.value)} /></label>
          <label className="font-mono text-xs">Base<input className={field} value={base} onChange={(event) => setBase(event.target.value)} /></label>
          <label className="font-mono text-xs">Head<input className={field} value={head} onChange={(event) => setHead(event.target.value)} /></label>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={`${btn} bg-ink text-paper`} disabled={!!busy || !selected || !base || !head} onClick={evaluateConnected} data-testid="action-guard-evaluate">
          Run read-only evaluation
        </button>
        <button type="button" className={btn} disabled={!!busy || !publicOwner || !publicRepo || !base || !head} onClick={evaluatePublic}>
          Read public repository
        </button>
        <button type="button" className={btn} disabled={!!busy || !evidence || !selected || evidence.providerState === "GITHUB_CHECKED" || !status?.connected} onClick={publish} data-testid="action-guard-publish">
          Publish GitHub check
        </button>
        <button type="button" className={btn} disabled={!!busy || !base || !head || !!evidence?.chainAnchor || !(selected && status?.connected) && !(publicOwner && publicRepo)} onClick={anchor} data-testid="action-guard-anchor">
          {busy === "anchor" ? "Anchoring on Hedera…" : "Anchor evidence on Hedera"}
        </button>
        <button type="button" className={btn} disabled={!evidence} onClick={download}>
          Download evidence JSON
        </button>
        <button type="button" className={btn} disabled={!!busy || (!status?.connected && !(publicOwner && publicRepo))} onClick={loadArchive}>
          {busy === "archive" ? "Loading archive…" : "Load this desk's archive"}
        </button>
      </div>
      <section className="mt-4 border border-ink bg-paper p-3" data-testid="action-guard-archive">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Archive · quantum-resistant</p>
        <h3 className="mt-1 font-serif text-2xl">One record per commit. Category-5 signed. Yours only.</h3>
        <p className="mt-2 text-sm">
          Each record is signed with a category-5 dual signature: ML-DSA-87 (NIST FIPS 204) and SLH-DSA-SHA2-256f (NIST FIPS 205). These resist known quantum attacks at the highest NIST level. The patch text is never stored and never written to the chain — only the digest, decision, and paths. There is no zero-knowledge proof; a ZK proof would hide the decision. This keeps the decision so a company can look it up. Hedera HCS is the ordered log. A database (when DATABASE_URL is set) is the years-long index. 100 commits a day is about 36 500 records a year; one Merkle root can cover a day in a single topic message.
        </p>
        <p className="mt-2 text-sm">{archiveNote}</p>
        {archive.length === 0 ? (
          <p className="mt-2 text-sm">No archived commits loaded for this account.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line border border-line">
            {archive.map((row) => (
              <li key={`${row.sequence}-${row.headCommit}`} className="px-3 py-2 font-mono text-xs">
                <span>{row.decision}</span> · {row.repository} · #{row.sequence}
              </li>
            ))}
          </ul>
        )}
      </section>
      {evidence && (
        <div className="mt-4" data-testid="action-guard-evidence">
          <p className="font-serif text-2xl" data-testid="action-guard-decision">Decision: {evidence.decision}</p>
          {evidence.providerState === "GITHUB_CHECKED" && <p className="mt-1 font-mono text-xs">Provider state: GITHUB_CHECKED. This is not a merge.</p>}
          <p className="mt-2 text-sm">{evidence.explanation}</p>
          <p className="mt-2 text-sm text-seal">
            AI risk note: Secret paths and workflow writes are refused or held before any human is asked. An agent cannot approve its own change. Full patch text for secrets is never collected. Category-5 seals bind the decision so a later quantum computer cannot rewrite the record. This desk does not run the agent; it only decides on what the agent already proposed.
          </p>
          {evidence.previous && (
            <p className="mt-2 text-sm">
              Previous result is {evidence.previous.decision}: {evidence.previous.reasonCodes.join(", ")}. It is not reused.
            </p>
          )}
          <dl className="mt-3 grid gap-1 text-sm sm:grid-cols-[9rem_1fr]">
            <dt className="font-mono text-xs text-muted">Repository</dt><dd>{evidence.owner}/{evidence.repository} · {evidence.visibility}</dd>
            <dt className="font-mono text-xs text-muted">Pull request</dt><dd>{evidence.pullRequestNumber ? `#${evidence.pullRequestNumber}` : "none"}</dd>
            <dt className="font-mono text-xs text-muted">Base</dt><dd className="break-all font-mono text-xs">{evidence.baseCommitSha}</dd>
            <dt className="font-mono text-xs text-muted">Head</dt><dd className="break-all font-mono text-xs">{evidence.headCommitSha}</dd>
            <dt className="font-mono text-xs text-muted">Patch digest</dt><dd className="break-all font-mono text-xs">{evidence.patchDigest}</dd>
            <dt className="font-mono text-xs text-muted">Policy</dt><dd>{evidence.policyId}@{evidence.policyVersion}</dd>
            <dt className="font-mono text-xs text-muted">Trust root</dt><dd>{evidence.trustRootFingerprint ?? "not attached"}</dd>
            <dt className="font-mono text-xs text-muted">FROST</dt><dd>{evidence.frostStatus}</dd>
            <dt className="font-mono text-xs text-muted">ML-DSA-87</dt><dd>{evidence.mlDsa87Status} · category 5</dd>
            <dt className="font-mono text-xs text-muted">SLH-DSA-SHA2-256f</dt><dd>{evidence.slhDsaStatus} · category 5</dd>
            <dt className="font-mono text-xs text-muted">External postcondition</dt>
            <dd>{evidence.postcondition?.url ? <a className="underline" href={evidence.postcondition.url}>GitHub check {evidence.postcondition.id}</a> : "none yet"}</dd>
            <dt className="font-mono text-xs text-muted">Hedera proof</dt>
            <dd>{evidence.chainAnchor ? <a className="underline" href={evidence.chainAnchor.transactionUrl}>Transaction {evidence.chainAnchor.transactionId}</a> : "not anchored"}</dd>
            {evidence.chainAnchor && <>
              <dt className="font-mono text-xs text-muted">HCS record</dt><dd>{evidence.chainAnchor.topicId} #{evidence.chainAnchor.sequence} · <a className="underline" href={evidence.chainAnchor.mirrorUrl}>mirror record</a></dd>
              <dt className="font-mono text-xs text-muted">Evidence digest</dt><dd className="break-all font-mono text-xs">{evidence.chainAnchor.evidenceDigest}</dd>
            </>}
          </dl>
          <ul className="mt-3 divide-y divide-line border border-line">
            {evidence.files.map((file) => (
              <li key={file.path} className="flex items-start justify-between gap-3 px-3 py-2 font-mono text-xs">
                <span className="break-all">{file.path}</span>
                <span>{file.kind === "secret" ? "DENIED — prohibited path" : file.kind === "workflow" ? "HELD — maintainer approval required" : "ordinary"}{file.contentOmitted ? " · content not collected" : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
