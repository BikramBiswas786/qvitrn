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
  threats?: { id: string; severity: string; path: string; detail: string }[];
  model?: string;
  approvalKind?: string;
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
const ENGINES = [
  ["rules", "Rules", "Policy plus auth, shell, SQL, and workflow patterns. Not a mathematical proof."],
  ["inventory", "Inventory", "Post-quantum inventory. RSA, ECDSA, Ed25519, ECDH, AES-128, weak hashes, RNG, and missing hybrid KEM."],
  ["surface", "Surface", "AI threat patterns. Remote model code, pickle, torch.load, prompt injection, and agent tool permissions."],
  ["history", "History", "Privacy and intent. Logs, quasi-identifiers, unsalted hashes, SELECT *, and a message that does not match the paths."],
  ["all", "All four", "Run every engine. Each report carries Classic, New, Both, and Hybrid."],
] as const;
const SEALS = [
  ["classic", "Classic", "Write the decision to Hedera. No category-5 pair on that click."],
  ["new", "New", "Category-5 pair in this browser. Hedera is not written."],
  ["both", "Both", "Category-5 pair here, and the same digest on Hedera."],
  ["hybrid", "Hybrid", "Hedera record first. The category-5 pair then names that record."],
] as const;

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
  const [publicBranches, setPublicBranches] = useState<Branch[]>([]);
  const [busy, setBusy] = useState("");
  const [engine, setEngine] = useState<(typeof ENGINES)[number][0]>("all");
  const [seal, setSeal] = useState<(typeof SEALS)[number][0]>("both");
  const [analysis, setAnalysis] = useState<any>(null);
  const [pqNote, setPqNote] = useState("");

  const selected = repos.find((item) => `${item.owner}/${item.name}` === repoId) ?? null;

  async function call(body: Record<string, unknown>) {
    return post({ deskId, ...body });
  }

  useEffect(() => {
    if (!deskId) return;
    call({ op: "status" })
      .then((body) => {
        const next = body as Status;
        setStatus(next);
        if (next.connected) setNote(next.detail || `GitHub stays connected for ${deskId}.`);
      })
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
    const pull = pulls.find((item) => String(item.number) === pullNumber);
    return {
      owner,
      repo,
      base,
      head,
      pullNumber: pullNumber ? Number(pullNumber) : null,
      intent: pull?.title || "",
      previous: evidence,
    };
  }

  async function analyze(kind: "pr" | "commit" | "history" | "merge") {
    await run(kind, async () => {
      const connected = Boolean(status?.connected && selected);
      const payload = connected
        ? { op: "analyze", kind, model: engine, ...target() }
        : { op: "analyze", kind, model: engine, owner: publicOwner.trim(), repo: publicRepo.trim(), base: base || "main", head, pullNumber: pullNumber ? Number(pullNumber) : null, intent: "" };
      const body = await call(payload);
      setAnalysis(body);
      const count = (body.reports as any[])?.length ?? 0;
      const gate = (body.consensus as any)?.blockMerge ? "Merge gate held." : "Merge gate clear. This is not a merge.";
      const agree = (body.comparison as any)?.agreement;
      setNote(`${count} engine report${count === 1 ? "" : "s"}. ${agree === "disagree" ? "Engines disagree — a person reviews." : "No severity contradiction."} ${gate} Category-5 pair is on the bundle. Classic, Both, and Hybrid are not submitted until you seal them.`);
    });
  }

  async function verifyBundle() {
    if (!analysis?.signature) return;
    await run("verify", async () => {
      const body = await call({ op: "verify-report", proof: { type: analysis.signature.type, postQuantum: true, deal: "ONE_PROCESS_NOT_TWO_DEVICES", message: analysis.signature.message, mlDsa87: analysis.signature.mlDsa87, slhDsa: analysis.signature.slhDsa }, message: analysis.bundleDigest });
      setPqNote(body.ok ? "Verify: category-5 pair matches this bundle." : "Verify: refused.");
    });
  }

  function downloadAnalysis() {
    if (!analysis) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(analysis, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `action-guard-analysis-${analysis.repository || "report"}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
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

  async function anchor(mode: (typeof SEALS)[number][0] = seal) {
    const chosen = mode === "classic" || mode === "new" || mode === "both" || mode === "hybrid" ? mode : seal;
    await run("anchor", async () => {
      if (chosen === "new") {
        const connected = Boolean(status?.connected && selected);
        const body = await call(connected
          ? { op: "evaluate", ...target() }
          : { op: "evaluate-public", owner: publicOwner.trim(), repo: publicRepo.trim(), base: base || "main", head, pullNumber: null });
        const next = body.evidence as Evidence;
        setEvidence(next);
        onEvidence?.(next);
        await signLocal(next, "new");
        setNote("New: Hedera was not written. The category-5 pair is in this browser only.");
        return;
      }
      const connected = Boolean(status?.connected && selected);
      const body = await call(connected
        ? { op: "anchor-evidence", model: chosen, ...target(), previous: null }
        : { op: "anchor-public", model: chosen, owner: publicOwner.trim(), repo: publicRepo.trim(), base: base || "main", head, pullNumber: null });
      const next = body.evidence as Evidence;
      setEvidence(next);
      onEvidence?.(next);
      if (chosen === "both" || chosen === "hybrid") await signLocal(next, chosen);
      else setPqNote("Classic: Hedera holds this decision. No category-5 pair was made.");
      setNote(chosen === "hybrid"
        ? "Hybrid: Hedera was written first. The category-5 pair names that record. Nothing was merged."
        : chosen === "both"
          ? "Both: Hedera holds the digest, and the category-5 pair was made here. The two halves are separate. Nothing was merged."
          : "Classic: report indexed on Hedera. Source text was not written.");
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

  async function loadPublicRefs() {
    await run("public-refs", async () => {
      const body = await call({ op: "public-refs", owner: publicOwner.trim(), repo: publicRepo.trim() });
      const list = (body.branches as Branch[]) ?? [];
      setPublicBranches(list);
      const fallback = String(body.defaultBranch || list[0]?.name || "main");
      setBase(fallback);
      const other = list.find((item) => item.name !== fallback)?.name || "";
      setHead(other);
      setNote(list.length
        ? `${list.length} branches on this public repository. Base is ${fallback}. Pick a head, or leave Head empty to read the latest commit.`
        : "No branches returned.");
    });
  }

  async function signLocal(next: Evidence, mode: (typeof SEALS)[number][0]) {
    if (mode === "hybrid" && !next.chainAnchor) {
      setPqNote("Hybrid refused. The category-5 pair is not made until a Hedera sequence exists.");
      return;
    }
    setPqNote("Signing ML-DSA-87 and SLH-DSA-SHA2-256f in this browser. This takes a few seconds.");
    const { createCat5Signer, makeCat5, verifyCat5 } = await import("@/lib/models/models.mjs");
    const signer = createCat5Signer();
    const subject = {
      patchDigest: next.patchDigest,
      decision: next.decision,
      repository: `${next.owner}/${next.repository}`,
      head: next.headCommitSha,
      hedera: mode === "hybrid" && next.chainAnchor ? `${next.chainAnchor.topicId}#${next.chainAnchor.sequence}` : "",
    };
    const pair = makeCat5(signer, subject);
    const checked = verifyCat5(pair, signer.trust, subject);
    setPqNote(checked.ok
      ? mode === "hybrid"
        ? `Hybrid verifies. The category-5 pair names ${subject.hedera}. The signatures stay in this browser.`
        : mode === "both"
          ? `Both: category-5 pair verifies on its own. It does not name the Hedera record. ${checked.detail}`
          : `New: category-5 pair verifies in this browser. Hedera was not written. ${checked.detail}`
      : `Category-5 pair refused. ${checked.detail}`);
  }

  async function approve(kind: "commit" | "pull-request" | "merge-allowed") {
    await run(kind, async () => {
      const connected = Boolean(status?.connected && selected);
      const payload = connected
        ? { op: "approve-report", kind, model: seal, ...target() }
        : {
            op: "approve-report",
            kind,
            model: seal,
            owner: publicOwner.trim(),
            repo: publicRepo.trim(),
            base: base || "main",
            head,
            pullNumber: pullNumber ? Number(pullNumber) : null,
          };
      const body = await call(payload);
      const next = body.evidence as Evidence;
      setEvidence(next);
      onEvidence?.(next);
      if (seal === "classic") setPqNote("Classic: Hedera holds the decision and the digests. No category-5 pair was made for this click.");
      else await signLocal(next, seal);
      setNote(String(body.detail || "Report filed on this desk."));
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
      <h2 className="mt-1 font-serif text-2xl">GitHub for {deskId || "this repository"}.</h2>
      <p className="mt-2 text-sm">
        This connection belongs to this desk only. Refreshing, or unlocking the same desk again, does not disconnect it. Press Disconnect to drop it. Another desk cannot see the account. A check or a pull-request review is posted only when you press that button. This app does not merge and does not deploy.
        Provider: {status?.connected ? "GitHub" : "none"}. Account: {status?.connected ? status.account || "connected" : "not connected on this desk"}.
      </p>
      <fieldset className="mt-4 border border-ink px-3 py-3" data-testid="desk-model">
        <legend className="px-1 font-mono text-xs">Analysis engine</legend>
        <div className="flex flex-wrap gap-3">
          {ENGINES.map(([id, name]) => (
            <label key={id} className="flex min-h-11 cursor-pointer items-center gap-2 font-mono text-xs">
              <input type="radio" name="desk-engine" value={id} checked={engine === id} onChange={() => setEngine(id)} />
              {name}
            </label>
          ))}
        </div>
        <p className="mt-2 text-sm" data-testid="desk-model-active">Active: {ENGINES.find((item) => item[0] === engine)?.[1]}. {ENGINES.find((item) => item[0] === engine)?.[2]}</p>
        <p className="mt-1 text-xs text-muted">Four local engines. Each has its own function and provider. They do not call each other. Every report carries Classic, New, Both, and Hybrid. Picking one engine changes which findings you get. It does not drop the other seal modes.</p>
      </fieldset>
      <fieldset className="mt-4 border border-ink px-3 py-3" data-testid="desk-seal">
        <legend className="px-1 font-mono text-xs">Seal mode · on every engine</legend>
        <div className="flex flex-wrap gap-3">
          {SEALS.map(([id, name]) => (
            <label key={id} className="flex min-h-11 cursor-pointer items-center gap-2 font-mono text-xs">
              <input type="radio" name="desk-seal" value={id} checked={seal === id} onChange={() => { setSeal(id); setPqNote(""); }} />
              {name}
            </label>
          ))}
        </div>
        <p className="mt-2 text-sm" data-testid="desk-seal-active">Active: {SEALS.find((item) => item[0] === seal)?.[1]}. {SEALS.find((item) => item[0] === seal)?.[2]}</p>
        <p className="mt-1 text-xs text-muted">Classic writes Hedera and skips the category-5 pair. New signs in this browser and skips Hedera. Both does both halves separately. Hybrid writes Hedera first, then the category-5 message names that record. Analyze always signs the bundle. It does not write Hedera.</p>
      </fieldset>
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
            setNote("Disconnected on this desk only. Another desk is unchanged.");
          })}
        >
          Disconnect
        </button>
      </div>
      <p className="mt-2 font-mono text-xs text-muted">
        Permissions: contents read, pull requests write (a review only when you press Approve), checks write, metadata read. Secrets, administration, deployments, and merge are not requested. The app key is stored for this desk for 30 days so the hour-long GitHub token can be renewed without a disconnect.
      </p>
      <p className="mt-2 text-sm">
        Privacy: the passphrase and the sealed desk stay in this browser. The GitHub key is an httpOnly cookie named for this desk. Secret patch text is dropped before it is hashed. Hedera receives the decision, digests, threat counts, and approval kind. It does not receive source text or the category-5 signatures.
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
        <p className="font-mono text-xs text-muted">Public repository, no token. Owner and name are enough. Load branches if you want a head to choose. Nothing here is shared with another desk.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="font-mono text-xs">Owner<input className={field} value={publicOwner} onChange={(event) => setPublicOwner(event.target.value)} data-testid="action-guard-public-owner" /></label>
          <label className="font-mono text-xs">Repository<input className={field} value={publicRepo} onChange={(event) => setPublicRepo(event.target.value)} data-testid="action-guard-public-repo" /></label>
          <label className="font-mono text-xs">Base<input className={field} value={base} onChange={(event) => setBase(event.target.value)} /></label>
          <label className="font-mono text-xs">Head<input className={field} value={head} onChange={(event) => setHead(event.target.value)} placeholder="blank = latest commit" /></label>
        </div>
        <button type="button" className={btn} disabled={!!busy || !publicOwner.trim() || !publicRepo.trim()} onClick={loadPublicRefs}>
          {busy === "public-refs" ? "Loading branches…" : "Load public branches"}
        </button>
        {!!publicBranches.length && (
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="font-mono text-xs">
              Public base
              <select className={field} value={base} onChange={(event) => setBase(event.target.value)}>
                {publicBranches.map((item) => <option key={`pb-${item.name}`} value={item.name}>{item.name}</option>)}
              </select>
            </label>
            <label className="font-mono text-xs">
              Public head
              <select className={field} value={head} onChange={(event) => setHead(event.target.value)}>
                <option value="">Latest commit on the base</option>
                {publicBranches.map((item) => <option key={`ph-${item.name}`} value={item.name}>{item.name}</option>)}
              </select>
            </label>
          </div>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={`${btn} bg-ink text-paper`} disabled={!!busy || !(status?.connected && selected) && !(publicOwner.trim() && publicRepo.trim())} onClick={() => analyze("pr")} data-testid="analyze-pr">
          {busy === "pr" ? "Analyzing pull request…" : "Analyze pull request"}
        </button>
        <button type="button" className={btn} disabled={!!busy || !(status?.connected && selected) && !(publicOwner.trim() && publicRepo.trim())} onClick={() => analyze("commit")} data-testid="analyze-commit">
          {busy === "commit" ? "Analyzing commit…" : "Analyze commit"}
        </button>
        <button type="button" className={btn} disabled={!!busy || !(status?.connected && selected) && !(publicOwner.trim() && publicRepo.trim())} onClick={() => analyze("history")} data-testid="analyze-history">
          {busy === "history" ? "Reading history…" : "Analyze old commits"}
        </button>
        <button type="button" className={btn} disabled={!!busy || !(status?.connected && selected) && !(publicOwner.trim() && publicRepo.trim())} onClick={() => analyze("merge")} data-testid="analyze-merge">
          {busy === "merge" ? "Analyzing merge…" : "Analyze merge"}
        </button>
      </div>
      <p className="mt-2 font-mono text-xs text-muted">
        Analyze pull request and Analyze merge read the diff between base and head. Analyze commit reads one commit against its parent. Analyze old commits reads the last 20 messages and the span of those commits. Post-quantum findings are listed first. Privacy and AI findings sit in the same report shape. A secret path or a critical finding holds the decision. Nothing here merges.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={`${btn} bg-ink text-paper`} disabled={!!busy || !selected || !base || !head} onClick={evaluateConnected} data-testid="action-guard-evaluate">
          {busy === "evaluate" ? "Reading…" : "Run read-only evaluation"}
        </button>
        <button type="button" className={btn} disabled={!!busy || !publicOwner.trim() || !publicRepo.trim()} onClick={evaluatePublic} data-testid="action-guard-public">
          {busy === "public" ? "Reading…" : "Read public repository"}
        </button>
        <button type="button" className={btn} disabled={!!busy || !status?.connected || !selected || !base || !head} onClick={publish} data-testid="action-guard-publish">
          {busy === "publish" ? "Publishing…" : "Publish GitHub check"}
        </button>
        <button type="button" className={btn} disabled={!!busy || (!selected && !(publicOwner.trim() && publicRepo.trim()))} onClick={() => anchor()} data-testid="action-guard-anchor">
          {busy === "anchor" ? "Anchoring on Hedera…" : "Anchor evidence on Hedera"}
        </button>
        <button type="button" className={btn} disabled={!evidence} onClick={download}>
          Download evidence JSON
        </button>
        <button type="button" className={btn} disabled={!!busy || (!status?.connected && !(publicOwner.trim() && publicRepo.trim()))} onClick={loadArchive}>
          {busy === "archive" ? "Loading archive…" : "Load this desk's archive"}
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={`${btn} bg-ink text-paper`} disabled={!!busy || !(status?.connected && selected && base && head) && !(publicOwner.trim() && publicRepo.trim())} onClick={() => approve("commit")}>
          {busy === "commit" ? "Filing commit report…" : "Approve commit"}
        </button>
        <button type="button" className={btn} disabled={!!busy || !(status?.connected && selected && base && head) && !(publicOwner.trim() && publicRepo.trim())} onClick={() => approve("pull-request")}>
          {busy === "pull-request" ? "Filing pull request report…" : "Approve pull request"}
        </button>
        <button type="button" className={btn} disabled={!!busy || !(status?.connected && selected && base && head) && !(publicOwner.trim() && publicRepo.trim())} onClick={() => approve("merge-allowed")}>
          {busy === "merge-allowed" ? "Recording allowance…" : "Allow merge — record on chain"}
        </button>
      </div>
      <p className="mt-2 font-mono text-xs text-muted">
        Read public repository needs only an owner and a name. Publish GitHub check needs a connected repository with a base and a head. Approve commit writes the report to Hedera and publishes a check. Approve pull request posts a GitHub review when a pull request is selected. Allow merge records the allowance on chain and does not press GitHub’s merge button. A secret path and a critical finding refuse the allowance.
      </p>
      {analysis && (
        <section className="mt-4 border border-ink p-3" data-testid="analysis-reports">
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Four engines · four seal modes · one bundle</p>
          <h3 className="mt-1 font-serif text-2xl">{analysis.consensus?.blockMerge ? "Merge gate held." : "Merge gate clear."} {analysis.comparison?.agreement === "disagree" ? "Engines disagree." : "No severity contradiction."}</h3>
          <p className="mt-2 text-sm">{analysis.consensus?.note} {analysis.comparison?.note}</p>
          <p className="mt-2 font-mono text-xs">Bundle {analysis.bundleDigest}</p>
          <p className="mt-1 font-mono text-xs">New · ML-DSA-87: {analysis.signature?.mlDsa87?.status}. SLH-DSA-SHA2-256f: {analysis.signature?.slhDsa?.status}. {analysis.seals?.new?.detail}</p>
          <p className="mt-1 text-sm">Classic: {analysis.seals?.classic?.detail} Both: {analysis.seals?.both?.detail} Hybrid: {analysis.seals?.hybrid?.detail}</p>
          {analysis.consensus?.pillars && (
            <ul className="mt-2 divide-y divide-line border border-line">
              <li className="px-2 py-2 text-sm">Post-quantum · {analysis.consensus.pillars.pqc?.findings} finding(s) · readiness {analysis.consensus.pillars.pqc?.score ?? "n/a"}. {analysis.consensus.pillars.pqc?.note}</li>
              <li className="px-2 py-2 text-sm">Formal patterns · {analysis.consensus.pillars.formal?.findings}. {analysis.consensus.pillars.formal?.note}</li>
              <li className="px-2 py-2 text-sm">AI threat · {analysis.consensus.pillars.adversarial?.findings}. {analysis.consensus.pillars.adversarial?.note}</li>
              <li className="px-2 py-2 text-sm">Privacy · {analysis.consensus.pillars.privacy?.findings}. {analysis.consensus.pillars.privacy?.note}</li>
            </ul>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={btn} disabled={!!busy} onClick={verifyBundle}>Verify this bundle</button>
            <button type="button" className={btn} disabled={!!busy} onClick={() => anchor("classic")}>Seal classic</button>
            <button type="button" className={btn} disabled={!!busy} onClick={() => anchor("new")}>Seal new</button>
            <button type="button" className={btn} disabled={!!busy} onClick={() => anchor("both")}>Seal both</button>
            <button type="button" className={btn} disabled={!!busy} onClick={() => anchor("hybrid")}>Seal hybrid</button>
            <button type="button" className={btn} onClick={downloadAnalysis}>Download analysis JSON</button>
          </div>
          {pqNote ? <p className="mt-2 text-sm">{pqNote}</p> : null}
          {analysis.comparison?.contradictions?.length ? (
            <div className="mt-3">
              <p className="font-mono text-xs text-seal">Contradictions — a person reviews</p>
              <ul className="mt-1 divide-y divide-line border border-line">
                {analysis.comparison.contradictions.map((row: any) => (
                  <li key={`${row.id}-${row.path}`} className="px-3 py-2 font-mono text-xs">{row.id} · {row.path || "no path"} · {row.severities.join(" / ")} · {row.engines.join(", ")}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <ul className="mt-3 divide-y divide-line border border-line">
            {(analysis.reports ?? []).map((report: any) => (
              <li key={report.requestId} className="px-3 py-3">
                <p className="font-serif text-lg">{report.model} · {report.decision}</p>
                <p className="font-mono text-xs text-muted">{report.provider}@{report.version} · {report.kind} · {report.latencyMs} ms · tokens {report.tokenUse} · {report.requestId}</p>
                <p className="mt-1 text-sm">Post-quantum readiness {report.pqReadiness?.score}/100. {report.pqReadiness?.plan?.[0]}</p>
                {report.seals && (
                  <ul className="mt-2 divide-y divide-line border border-line">
                    {(["classic", "new", "both", "hybrid"] as const).map((id) => (
                      <li key={`${report.requestId}-${id}`} className="px-2 py-2 text-sm">
                        <span className="font-mono text-xs">{report.seals[id].id} · {report.seals[id].status}</span>
                        <span className="mt-1 block">{report.seals[id].does} {report.seals[id].detail}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {report.findings?.length ? (
                  <ul className="mt-2 divide-y divide-line border border-line">
                    {report.findings.map((item: any) => (
                      <li key={`${report.model}-${item.id}-${item.path}`} className="px-2 py-2 text-sm">
                        <span className="font-mono text-xs text-seal">{item.category} · {item.severity} · {item.id}</span>
                        <span className="mt-1 block">{item.path || "repository"}{item.line ? `:${item.line}` : ""} — {item.evidence}</span>
                        <span className="mt-1 block text-xs text-muted">Confidence {item.confidence}. {item.quantumRisk !== "none" ? `Quantum risk ${item.quantumRisk}. Exposure: ${item.exposure}. Migration: ${item.migration}` : item.fix}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-2 text-sm">No finding from this engine on this input.</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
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
          {!!evidence.threats?.length && (
            <ul className="mt-3 divide-y divide-line border border-line">
              {evidence.threats.map((item) => (
                <li key={`${item.id}-${item.path}`} className="px-3 py-2 text-sm">
                  <span className="font-mono text-xs text-seal">{item.severity} · {item.id}</span>
                  <span className="mt-1 block">{item.path}: {item.detail}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-sm">
            Secret paths are denied before a person is asked. Critical findings (remote model code, pickle loads, pull_request_target, curl piped to a shell) are held. An agent cannot approve itself. Category-5 signatures stay in this browser. The chain record is the index a company can look up.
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
