import { useEffect, useRef, useState } from "react";
import { DeskNotices, publishDeskNotice } from "@/components/actionguard/desk-notices";
import { MIDNIGHT_TX_NOTE } from "@/lib/actionguard/engines.mjs";
import { networkName } from "@/lib/actionguard/seats/ids.mjs";
import { sealOnMidnight, verifyMidnightSeal } from "./rail";
import { noticeId } from "@/lib/actionguard/notices.mjs";
import { hex, memberLeaf, openMembership, random32 } from "@/lib/midnight/membership.mjs";

type Finding = {
  id?: string;
  path?: string;
  line?: number | string | null;
  severity?: string;
  category?: string;
  evidence?: string;
  fix?: string;
  migration?: string;
  exposure?: string;
};
type EngineReport = {
  model?: string;
  name?: string;
  decision?: string;
  requestId?: string;
  findings?: Finding[];
  brief?: { paragraph?: string; points?: string[] };
  pqReadiness?: { score?: number };
};
type Analysis = {
  reports?: EngineReport[];
  consensus?: { blockMerge?: boolean; decision?: string; draft?: { paragraph?: string; points?: string[] } };
  comparison?: { agreement?: string };
  signature?: {
    type?: string;
    message?: string;
    mlDsa87?: { status?: string; value?: string };
    slhDsa?: { status?: string; value?: string };
  };
  bundleDigest?: string;
  repository?: string;
  headSha?: string;
  baseSha?: string;
  read?: { kind?: string; note?: string; fileCount?: number; commitCount?: number; collapsed?: boolean };
  comment?: string;
};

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
    network?: string;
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
  ["rules", "Rules", "Hard veto on secret paths, private keys, live tokens, pull_request_target, curl|sh, eval/exec, auth forced open, SQL injection, SSRF, prototype pollution, path traversal, and auth short-circuits. Patterns only — not a Z3 proof."],
  ["inventory", "Inventory", "Shor/Grover/HNDL inventory: RSA/RSA-OAEP, ECDSA, Ed25519, ECDH/X25519 without hybrid KEM, weak curves, AES-128/GCM nonce risks, MD5/SHA-1, DES, weak RNG, small keys, and lattice-only without a second family."],
  ["surface", "Surface", "AI supply-chain and jailbreak surface: pickle/torch/safetensors, Trojan Source unicode, planted instructions (including advanced jailbreak phrasing), LangChain/shell tools, unpinned models. Deterministic patterns — no model is called."],
  ["history", "History", "Privacy flow and intent: PII in logs or client storage, unsalted low-entropy hashes, quasi-identifiers, training without retention, and commit messages that do not match the paths touched."],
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

function noteHeld(account: string, item: Evidence, seat?: string) {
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
    }, seat);
  }
}


/** Midnight repository desk only. This file can reach /api/rail/midnight and nothing else. */
export function MidnightLiveRepository({ deskId = "", onEvidence }: { deskId?: string; onEvidence?: (evidence: Evidence) => void }) {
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
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [roll, setRoll] = useState<{ secret: Uint8Array; nonce: Uint8Array; leaf: Uint8Array }[]>([]);
  const [spentNullifiers, setSpentNullifiers] = useState<Set<string>>(() => new Set());
  const [memberNote, setMemberNote] = useState("");
  const [memberReceipt, setMemberReceipt] = useState<{ root: string; nullifier: string } | null>(null);
  const reportRef = useRef<HTMLElement | null>(null);
  const [verifyText, setVerifyText] = useState("");
  const [sealOut, setSealOut] = useState<Record<string, string>>({});
  const [chainTx, setChainTx] = useState<{ tx?: string; url?: string; statement: string; detail: string; payload?: string; signatures?: { mlDsa87: string; slhDsa: string } } | null>(null);
  const [sealRecords, setSealRecords] = useState<Record<string, { tx?: string; url?: string; statement: string; detail: string; payload?: string }>>({});

  const selected = repos.find((item) => `${item.owner}/${item.name}` === repoId) ?? null;

  async function call(body: Record<string, unknown>) {
    return post({ deskId, seat: "midnight", chain: "midnight", ...body });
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
        ? { op: "analyze", kind, model: "all", ...target() }
        : { op: "analyze", kind, model: "all", owner: publicOwner.trim(), repo: publicRepo.trim(), base: base || "main", head, pullNumber: pullNumber ? Number(pullNumber) : null, intent: "" };
      const body = await call(payload);
      const report = body as Analysis;
      setAnalysis(report);
      setVerifyText("");
      setSealOut({});
      setSealRecords({});
      const count = report.reports?.length ?? 0;
      const gate = report.consensus?.blockMerge ? "Gate held. Allow merge stays off." : "Gate clear. This is not a merge.";
      const agree = report.comparison?.agreement;
      const scope = report.read?.note ? `${report.read.note} ` : "";
      setNote(`${scope}${count} engine report${count === 1 ? "" : "s"}. ${agree === "disagree" ? "Engines disagree — a person reviews." : "No severity contradiction."} ${gate} Bundle ${report.bundleDigest || ""}. Run the same compare again and this digest matches. Classic, Both, and Hybrid are not submitted until you seal them.`);
      requestAnimationFrame(() => reportRef.current?.scrollIntoView({ block: "nearest" }));
    });
  }

  function writeSeal(id: "classic" | "new" | "both" | "hybrid", paragraph: string) {
    setSealOut((current) => ({ ...current, [id]: paragraph }));
  }

  function rememberSeal(id: string, sent: Sent, statement: string) {
    const record = { tx: sent.tx, url: sent.url, statement, detail: sent.detail, payload: sent.payload };
    setChainTx({ ...record, signatures: sent.signatures });
    if (id === "on-chain" || id === "classic" || id === "new" || id === "both" || id === "hybrid") {
      setSealRecords((current) => ({ ...current, [id]: record }));
    }
  }

  function clip(value: unknown, size = 20) {
    const text = String(value ?? "");
    return text.length <= size ? text : `${text.slice(0, size)}…`;
  }

  

  async function verifyBundle() {
    // A Midnight seal is verified under the desk's pinned keys. Keys are never sent from the page.
    const last = chainTx;
    if (last?.signatures && /^[0-9a-f]{64}$/.test(last.statement)) {
      const signatures = last.signatures;
      await run("verify", async () => {
        const checked = await verifyMidnightSeal(last.statement, signatures, last.payload || undefined);
        setVerifyText(`${checked.ok ? "Verified" : "Refused"}: statement ${last.statement}. ${checked.detail}`);
      });
      return;
    }
    if (!analysis?.signature) {
      setVerifyText("No report is loaded. Analyze a pull request, commit, or merge first.");
      return;
    }
    const signature = analysis.signature;
    const bundleDigest = analysis.bundleDigest;
    const repository = analysis.repository;
    const headSha = analysis.headSha;
    await run("verify", async () => {
      const body = await call({ op: "verify-report", proof: { type: signature.type, postQuantum: true, deal: "ONE_PROCESS_NOT_TWO_DEVICES", message: signature.message, mlDsa87: signature.mlDsa87, slhDsa: signature.slhDsa }, message: bundleDigest });
      const ml = signature.mlDsa87?.status || "missing";
      const slh = signature.slhDsa?.status || "missing";
      setVerifyText(body.ok
        ? `Verify rechecked the report signature over ${bundleDigest}. Repository ${repository || "unknown"}. Head ${clip(headSha, 12) || "not named"}. ML-DSA-87 ${ml}. SLH-DSA-SHA2-256f ${slh}. The pair matches this bundle. Those keys were made for that response, so this is self-consistent only; seal on Midnight to verify under the pinned desk keys.`
        : `Verify refused ${bundleDigest}. ML-DSA-87 ${ml}. SLH-DSA-SHA2-256f ${slh}. ${body.detail || "The pair does not match."}`);
    });
  }

  type SealSource = { repository?: string; decision?: string; head?: string; digest?: string };
  type Sent = { ok: boolean; tx: string; url: string; detail: string; statement: string; payload: string; signatures?: { mlDsa87: string; slhDsa: string } };

  async function ensureReceipt() {
    if (memberReceipt) return true;
    let cards = roll;
    if (!cards.length) {
      const secret = random32();
      const nonce = random32();
      const leaf = await memberLeaf(secret, nonce);
      cards = [{ secret, nonce, leaf }];
      setRoll(cards);
      setMemberNote(`Signer 1 is on the roll. The public leaf starts ${hex(leaf).slice(0, 16)}. The secret stays in this tab. It is not the thing you publish.`);
    }
    const opened = await openMembership({
      secret: cards[0].secret,
      nonce: cards[0].nonce,
      index: 0,
      leaves: cards.map((card) => card.leaf),
      spent: spentNullifiers,
    });
    setMemberNote(opened.detail || "");
    if (!opened.ok || !opened.nullifier || !opened.root) return false;
    setMemberReceipt({ root: opened.root, nullifier: opened.nullifier });
    setSpentNullifiers((prev) => new Set(prev).add(opened.nullifier as string));
    return true;
  }

  /**
   * Midnight desk only. The server rebuilds the 32-byte statement from these fields, refuses an empty desk,
   * signs it with the desk's ML-DSA-87 and SLH-DSA-SHA2-256f keys, then deploys the bound seal JSON.
   * No browser-wallet fallback, no other chain.
   */
  async function submitSelected(label: string, source: SealSource): Promise<Sent> {
    const proved = await ensureReceipt();
    if (!proved) {
      return {
        ok: false,
        tx: "",
        url: "",
        detail: "The membership check refused. The browser holds the secret. Nothing was sent.",
        statement: "none (nothing was sent)",
        payload: "",
      };
    }
    const sealed = await sealOnMidnight({
      deskId,
      kind: label,
      label,
      repository: source.repository,
      decision: source.decision,
      head: source.head,
      evidenceDigest: source.digest,
    }, true);
    return {
      ok: sealed.ok,
      tx: sealed.tx || "",
      url: sealed.url || "",
      detail: sealed.detail,
      statement: sealed.statement || "none (nothing was sent)",
      payload: sealed.payload ?? "",
      signatures: sealed.signatures,
    };
  }

  function pairNote(sent: Sent) {
    return sent.signatures ? ` ML-DSA-87 and SLH-DSA-SHA2-256f signed statement ${sent.statement} with the Midnight desk keys before it was sent (${clip(sent.signatures.mlDsa87, 16)}, ${clip(sent.signatures.slhDsa, 16)}).` : "";
  }

  function sourceOf(tag: string) {
    if (analysis?.bundleDigest && /^sha384:[0-9a-f]{96}$/.test(analysis.bundleDigest) && analysis.repository?.includes("/")) {
      return { repository: analysis.repository, decision: analysis.consensus?.decision || "", digest: analysis.bundleDigest, head: analysis.headSha || "" };
    }
    if (evidence?.patchDigest && /^sha384:[0-9a-f]{96}$/.test(evidence.patchDigest) && evidence.owner && evidence.repository) {
      return { repository: `${evidence.owner}/${evidence.repository}`, decision: evidence.decision, digest: evidence.patchDigest, head: evidence.headCommitSha };
    }
    return null;
  }

  async function readingFor(tag: string): Promise<SealSource | null> {
    const ready = sourceOf(tag);
    if (ready?.digest) return ready;
    const connected = Boolean(status?.connected && selected);
    const owner = connected ? selected?.owner || "" : publicOwner.trim();
    const repo = connected ? selected?.name || "" : publicRepo.trim();
    if (!owner || !repo) {
      setNote("Pick a repository. A seal with no reading is refused. Nothing was sent.");
      return null;
    }
    const body = await call({
      op: "analyze",
      kind: pullNumber ? "pr" : head ? "merge" : "commit",
      model: "all",
      owner,
      repo,
      base: base || "main",
      head,
      pullNumber: pullNumber ? Number(pullNumber) : null,
      intent: "",
    });
    const report = body as Analysis;
    if (!report.bundleDigest || !/^sha384:[0-9a-f]{96}$/.test(report.bundleDigest) || !report.repository?.includes("/")) {
      setNote("The reading did not return a digest. Nothing was sent.");
      return null;
    }
    setAnalysis(report);
    setVerifyText("");
    return { repository: report.repository, decision: report.consensus?.decision || "", digest: report.bundleDigest, head: report.headSha || "" };
  }

  function sealed(sent: Sent) {
    return Boolean(sent.ok && /^[0-9a-f]{64}$/.test(sent.tx));
  }

  async function sealClassic() {
    await run("classic", async () => {
      const source = await readingFor("classic");
      if (!source) return;
      const sent = await submitSelected("classic", source);
      if (!sealed(sent)) {
        setNote(sent.detail || "Midnight Preview did not produce a transaction. Nothing was sealed.");
        return;
      }
      rememberSeal("classic", sent, sent.statement);
      writeSeal("classic", `Classic for ${source.repository}, decision ${source.decision || "unset"}. Statement ${sent.statement}. Transaction ${sent.tx}. ${sent.detail}`);
    });
  }

  async function sealNew() {
    await run("new", async () => {
      const source = await readingFor("new");
      if (!source) return;
      const sent = await submitSelected("new", source);
      if (!sealed(sent)) {
        setNote(sent.detail || "Midnight Preview did not produce a transaction. Nothing was sealed.");
        return;
      }
      rememberSeal("new", sent, sent.statement);
      writeSeal("new", `New for ${source.repository}, decision ${source.decision || "unset"}, head ${clip(source.head, 12) || "unset"}. Statement ${sent.statement}. Transaction ${sent.tx}. ${sent.detail}${pairNote(sent)}`);
    });
  }

  async function sealBoth() {
    await run("both", async () => {
      const source = await readingFor("both");
      if (!source) return;
      const sent = await submitSelected("both", source);
      if (!sealed(sent)) {
        setNote(sent.detail || "Midnight Preview did not produce a transaction. Nothing was sealed.");
        return;
      }
      rememberSeal("both", sent, sent.statement);
      writeSeal("both", `Both for ${source.repository}. Statement ${sent.statement}. Transaction ${sent.tx}. ${sent.detail}${pairNote(sent)}`);
    });
  }

  async function sealHybrid() {
    await run("hybrid", async () => {
      const source = await readingFor("hybrid");
      if (!source) return;
      const sent = await submitSelected("hybrid", source);
      if (!sealed(sent)) {
        setNote(sent.detail || "Midnight Preview did not produce a transaction. Nothing was sealed.");
        return;
      }
      rememberSeal("hybrid", sent, sent.statement);
      writeSeal("hybrid", `Hybrid for ${source.repository}. Statement ${sent.statement}. Transaction ${sent.tx}. ${sent.detail}${pairNote(sent)}`);
    });
  }

  async function anchorEverything() {
    await run("everything", async () => {
      const source = await readingFor("everything");
      if (!source) return;
      const sent = await submitSelected("everything", source);
      if (!sealed(sent)) {
        setNote(sent.detail || "Midnight Preview did not produce a transaction. Nothing was sealed.");
        return;
      }
      const line = `Everything for ${source.repository}. One chain record covers classic, both, and hybrid. Statement ${sent.statement}. Transaction ${sent.tx}. ${sent.detail}`;
      rememberSeal("classic", sent, sent.statement);
      rememberSeal("both", sent, sent.statement);
      rememberSeal("hybrid", sent, sent.statement);
      writeSeal("classic", line);
      writeSeal("both", line);
      writeSeal("hybrid", line);
      setNote(line);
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
      noteHeld(status?.account || "", next, "midnight");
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
      noteHeld("", next, "midnight");
      setNote("Public read finished. No token was used. No check was published.");
    });
  }

  async function postComment(id = "latest") {
    if (!analysis?.bundleDigest || !analysis.repository) {
      setNote("Analyze first. The comment is the proof of that read. Nothing was posted.");
      return;
    }
    if (!status?.connected) {
      setNote("Connect GitHub on this desk. A public repository and a private repository use the same comment. Nothing was posted.");
      return;
    }
    const record = id === "latest" ? chainTx : sealRecords[id];
    const [owner, repo] = analysis.repository.split("/");
    await run(id === "latest" ? "comment" : `comment-${id}`, async () => {
      const body = await call({
        op: "post-comment",
        kind: analysis.read?.kind || "commit",
        model: "all",
        owner,
        repo,
        base: analysis.baseSha || base,
        head: analysis.headSha || head,
        pullNumber: pullNumber ? Number(pullNumber) : null,
        sealJson: record?.payload || "",
        tx: record?.tx || "",
      });
      setNote(String(body.detail || "Comment posted. Nothing was merged."));
    });
  }

  async function enrollSigner() {
    const secret = random32();
    const nonce = random32();
    const leaf = await memberLeaf(secret, nonce);
    setRoll((prev) => [...prev, { secret, nonce, leaf }]);
    setMemberNote(`Signer ${roll.length + 1} is on the roll. The public leaf starts ${hex(leaf).slice(0, 16)}. The secret stays in this tab. It is not the thing you publish.`);
  }

  async function proveSigner() {
    if (!roll.length) {
      setMemberNote("Enroll a signer first. Nothing was proved.");
      return;
    }
    const leaves = roll.map((card) => card.leaf);
    const opened = await openMembership({ secret: roll[0].secret, nonce: roll[0].nonce, index: 0, leaves, spent: spentNullifiers });
    setMemberNote(opened.detail || "");
    if (opened.ok && opened.nullifier && opened.root) {
      setMemberReceipt({ root: opened.root, nullifier: opened.nullifier });
      setSpentNullifiers((prev) => new Set(prev).add(opened.nullifier as string));
    }
  }

  async function publish() {
    await run("publish", async () => {
      const body = await call({ op: "publish-check", ...target(), previous: null });
      setEvidence(body.evidence as Evidence);
      setNote(body.detail || "GitHub check published. Nothing was merged. A failing check stops the merge only if this repository requires Q-VITRN Action Guard.");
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

  async function onChainSeat(label = "on-chain") {
    await run("seat-onchain", async () => {
      const source = await readingFor(label);
      if (!source) return;
      const sent = await submitSelected(label, source);
      if (!sealed(sent)) {
        setNote(sent.detail || "Midnight Preview did not produce a transaction. Nothing was sealed.");
        return;
      }
      rememberSeal(label === "on-chain" ? "on-chain" : label, sent, sent.statement);
      setNote(`Midnight Preview transaction ${sent.tx}. Statement ${sent.statement}. No other chain was called.${pairNote(sent)}`);
    });
  }

  async function approve(kind: "commit" | "pull-request" | "merge-allowed") {
    if (!analysis?.bundleDigest || analysis.consensus?.decision !== "PROPOSED" || analysis.consensus?.blockMerge) {
      const decision = analysis?.consensus?.decision;
      setNote(decision
        ? `Refused. The report is ${decision}. Approve commit, Approve pull request, and Allow merge stay off until the decision is PROPOSED. Nothing was sent.`
        : "Refused. Analyze a repository first. An allowance without a report is not sent.");
      return;
    }
    await onChainSeat(kind);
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

  const allowanceOpen = Boolean(analysis?.bundleDigest) && analysis?.consensus?.decision === "PROPOSED" && analysis?.consensus?.blockMerge !== true;
  const groups = [
    ["security", "Secrets and dangerous checks"],
    ["privacy", "Personal data"],
    ["post-quantum", "Constructions that will not hold a long record"],
    ["ai-threat", "Code or text that can make a tool act on its own"],
  ] as const;
  const commentSheet = analysis ? (
    <section className="mt-4 border border-ink" data-testid="comment-sheet">
      <div className="border-b border-ink px-4 py-3">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Comment</p>
        <h3 className="mt-1 font-serif text-2xl">{analysis.repository || "This repository"}</h3>
        <p className="mt-1 text-sm">{analysis.consensus?.decision || "unset"}. {analysis.read?.note}</p>
        <p className="mt-2 break-all font-mono text-xs">Bundle {analysis.bundleDigest}</p>
      </div>
      <div className="grid sm:grid-cols-2">
        {groups.map(([category, title]) => {
          const rows = (analysis.reports ?? []).flatMap((report) => (report.findings ?? []).filter((item) => item.category === category));
          return (
            <div key={category} className="border-b border-line px-4 py-3 sm:odd:border-r">
              <p className="font-mono text-xs tracking-widest text-muted uppercase">{title}</p>
              {rows.length === 0 ? <p className="mt-1 text-sm">None in this diff.</p> : (
                <ul className="mt-1 list-disc pl-5 text-sm">
                  {rows.slice(0, 6).map((item) => (
                    <li key={`${category}-${item.id}-${item.path}-${item.line ?? ""}`} className="mt-1">
                      {item.severity} {item.id} at {item.path || "this change"}{item.line ? `:${item.line}` : ""}. {item.evidence}. {item.fix}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      <div className="border-b border-ink px-4 py-3">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Seal JSON</p>
        {chainTx?.payload ? (
          <pre className="mt-2 max-h-40 overflow-auto font-mono text-[10px]" data-testid="comment-seal-json">{chainTx.payload}</pre>
        ) : (
          <p className="mt-2 text-sm">No seal yet. Press one seal. The contract JSON is added to this comment when a transaction exists.</p>
        )}
        {chainTx?.tx ? <p className="mt-2 break-all font-mono text-xs"><a className="underline" href={chainTx.url}>Transaction {chainTx.tx}</a></p> : null}
      </div>
      <div className="flex flex-wrap gap-2 px-4 py-3">
        <button type="button" className={`${btn} bg-ink text-paper`} disabled={!!busy || !status?.connected} onClick={() => void postComment()} data-testid="post-comment">
          {busy === "comment" ? "Posting…" : "Post this comment"}
        </button>
        <button type="button" className={btn} disabled={!!busy} onClick={verifyBundle} data-testid="verify-bundle">Verify this bundle</button>
        <button type="button" className={btn} onClick={downloadAnalysis}>Download analysis JSON</button>
      </div>
      {verifyText ? <p className="px-4 pb-3 text-sm" data-testid="verify-text">{verifyText}</p> : null}
    </section>
  ) : null;

  return (
    <section className="mt-6 border border-ink bg-paper p-4" data-testid="action-guard-live">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">This desk only</p>
      <h2 className="mt-1 font-serif text-2xl">GitHub for {deskId || "this repository"}.</h2>
      <p className="mt-2 text-sm">
        This connection belongs to this desk only. Refreshing, or unlocking the same desk again, does not disconnect it. Press Disconnect to drop it. Another desk cannot see the account. A check or a pull-request review is posted only when you press that button. This app does not merge and does not deploy.
        Provider: {status?.connected ? "GitHub" : "none"}. Account: {status?.connected ? status.account || "connected" : "not connected on this desk"}.
      </p>
      <section className="mt-4 border border-ink p-3" data-testid="desk-engines">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Four engines · always on</p>
        <p className="mt-2 text-sm">Four local engines. They do not call a vendor model and they do not call each other. Rules, crypto inventory, AI-surface patterns, and commit history. The bundle digest is a pure function of this diff: the same compare returns the same sha384. ML-DSA-87 and SLH-DSA-SHA2-256f sign that digest. A high or critical finding holds the gate. A secret path denies it.</p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {ENGINES.map(([id, name, blurb]) => (
            <li key={id} className="border border-line px-3 py-2">
              <p className="font-serif text-lg">{name}</p>
              <p className="mt-1 text-sm">{blurb}</p>
            </li>
          ))}
        </ul>
      </section>
      {busy ? <p className="mt-1 font-mono text-xs text-seal">Working: {busy}</p> : null}
      {note ? <p className="mt-2 text-sm" data-testid="action-guard-live-note">{note}</p> : null}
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
      <p className="mt-2 text-sm" data-testid="github-install-line">
        Connect GitHub opens GitHub in this browser and asks you to install a new App on the account you sign into there. A login that already exists in another tool does not authorize this site. Analyze, seal, comment, and the check stay off until that install finishes and this page shows an account.
      </p>
      <p className="mt-2 font-mono text-xs text-muted">
        Permissions: contents read, pull requests write (a comment or a review only when you press that button), checks write, metadata read. Secrets, administration, deployments, and merge are not requested. The app key is stored for this desk for 30 days so the hour-long GitHub token can be renewed without a disconnect.
      </p>
      <p className="mt-2 text-sm">
        Privacy: the passphrase and the sealed desk stay in this browser. The GitHub key is an httpOnly cookie named for this desk and this seat. Secret patch text is dropped before it is hashed. {"This Midnight desk deploys one Preview contract per seal. The seal JSON is the contract state inside that transaction. No other chain is called."}
      </p>
      {status?.connected && status.account ? <DeskNotices account={status.account} seat={"midnight"} /> : null}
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
      <div className="mt-3 border border-ink p-3" data-testid="read-row">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Read</p>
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
          <button type="button" className={btn} disabled={!!busy || !selected || !base || !head} onClick={evaluateConnected} data-testid="action-guard-evaluate">
            {busy === "evaluate" ? "Reading…" : "Run read-only evaluation"}
          </button>
          <button type="button" className={btn} disabled={!!busy || !publicOwner.trim() || !publicRepo.trim()} onClick={evaluatePublic} data-testid="action-guard-public">
            {busy === "public" ? "Reading…" : "Read public repository"}
          </button>
          <button type="button" className={btn} disabled={!!busy || !status?.connected || !selected || !base || !head} onClick={publish} data-testid="action-guard-publish">
            {busy === "publish" ? "Publishing…" : "Publish GitHub check"}
          </button>
          <button type="button" className={btn} disabled={!evidence} onClick={download}>
            Download evidence JSON
          </button>
          <button type="button" className={btn} disabled={!!busy || (!status?.connected && !(publicOwner.trim() && publicRepo.trim()))} onClick={loadArchive}>
            {busy === "archive" ? "Loading archive…" : "Load this desk's archive"}
          </button>
        </div>
        <p className="mt-2 font-mono text-xs text-muted">One row. These read the change or publish the check. Nothing here merges. The reading opens under this row.</p>
      </div>
      {note ? <p className="mt-2 text-sm" data-testid="analyze-result-note">{note}</p> : null}
      {analysis && (
        <section ref={reportRef} className="mt-4 border border-ink p-3" data-testid="analysis-reports">
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Draft · four readings, one bundle</p>
          <h3 className="mt-1 font-serif text-2xl" data-testid="gate-line">{analysis.consensus?.blockMerge ? "Gate held." : "Gate clear."}</h3>
          {analysis.read?.note ? <p className="mt-2 text-sm" data-testid="analyze-scope">{analysis.read.note}</p> : null}
          <p className="mt-2 text-sm">{analysis.consensus?.draft?.paragraph}</p>
          <p className="mt-2 font-mono text-xs text-muted">Same compare, same bundle digest. The signature keys on this response are new each time; the digest is not. A denied or held report can still be sealed as a receipt. It cannot be approved.</p>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {(analysis.consensus?.draft?.points ?? []).map((line: string) => (
              <li key={line} className="mt-1">{line}</li>
            ))}
          </ul>
          <p className="mt-3 font-mono text-xs">Bundle {analysis.bundleDigest}</p>
          <p className="mt-1 text-sm">ML-DSA-87 {analysis.signature?.mlDsa87?.status || "not signed"}. SLH-DSA-SHA2-256f {analysis.signature?.slhDsa?.status || "not signed"}.</p>
          {!evidence ? commentSheet : null}
          <ul className="mt-4 space-y-4">
            {(analysis.reports ?? []).map((report) => (
              <li key={report.requestId} className="list-none border-t border-line pt-3">
                <p className="font-serif text-lg">{report.name || report.model} · {report.decision}</p>
                <p className="mt-1 text-sm">{report.brief?.paragraph}</p>
                {report.model === "crypto-inventory" ? (
                  <p className="mt-1 font-mono text-xs text-muted">Constructions checked on this diff. Score {report.pqReadiness?.score}/100. A low score means a weak construction was added, not that a quantum computer ran.</p>
                ) : null}
                <ul className="mt-2 list-disc pl-5 text-sm">
                  {(report.brief?.points ?? []).map((line: string) => (
                    <li key={`${report.requestId}-${line}`} className="mt-1">{line}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="mt-4 border border-ink p-3" data-testid="anchor-chain">
        <p className="font-mono text-xs tracking-widest text-seal uppercase">Anchor chain</p>
        <p className="mt-2 text-sm">This desk writes {networkName("midnight")} only. It does not offer another chain, and it cannot fall back to one.</p>
        <div className="mt-4 border border-line p-3" data-testid="member-roll">
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Approved signers</p>
          <p className="mt-2 text-sm">Anyone who can ask this desk can otherwise deploy a seal, and the contract cannot say which person did. This roll is the check the page can do today. The browser holds the secret and builds the leaf. This page checks that the Merkle path rebuilds the root, then spends the nullifier so the same secret cannot prove twice. The public receipt is the root and the nullifier. It does not name the leaf. The contract, when you seal, commits the seal JSON only: statement, desk, digest, signature digests. It does not store the leaf and it does not check the path. The wallet signs that deploy and pays DUST. <a className="underline" href="/papers/seal-allow.compact">seal-allow.compact</a> is the circuit that would check the path on the ledger. It has no Preview address.</p>
          <p className="mt-2 text-sm" data-testid="proof-before-prove">
            Prove once stays in this browser. It does not call a proof server. A Compact prove would send private witnesses to http://localhost:6300, and this hosted page cannot reach that port. Do not expect a ledger proof until that server is running on your own machine and the proof-server dot is green. This button will not send the witness there.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={() => void enrollSigner()} data-testid="guard-enroll">Enroll one signer</button>
            <button type="button" className={btn} disabled={!roll.length} onClick={() => void proveSigner()} data-testid="guard-prove">Prove once</button>
          </div>
          <p className="mt-2 font-mono text-xs text-muted">Roll size {roll.length}. Nullifiers spent in this tab {spentNullifiers.size}. Press Prove once a second time on the same signer and it is refused. A seal press does this step itself when no receipt exists yet.</p>
          {memberNote ? <p className="mt-2 text-sm" data-testid="guard-member-note">{memberNote}</p> : null}
          {memberReceipt ? (
            <div className="mt-2 break-all font-mono text-xs" data-testid="guard-member-receipt">
              <p>root {memberReceipt.root}</p>
              <p>nullifier {memberReceipt.nullifier}</p>
              <p>leaf index is not in this receipt</p>
            </div>
          ) : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={`${btn} bg-ink text-paper`} data-testid={`anchor-chain-${"midnight"}`}>
            {networkName("midnight")}
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={`${btn} bg-ink text-paper`} disabled={!!busy} onClick={() => void onChainSeat()} data-testid="onchain-seat">
            {busy === "seat-onchain" ? "Asking the chain…" : `On-chain ${networkName("midnight")}`}
          </button>
          <button type="button" className={btn} disabled={!!busy} onClick={() => void sealClassic()} data-testid="seal-classic-chain">
            {busy === "classic" ? "Asking…" : "Seal classic"}
          </button>
          <button type="button" className={btn} disabled={!!busy} onClick={() => void sealNew()} data-testid="seal-new-chain">
            {busy === "new" ? "Asking…" : "Seal new"}
          </button>
          <button type="button" className={btn} disabled={!!busy} onClick={() => void sealBoth()} data-testid="seal-both-chain">
            {busy === "both" ? "Asking…" : "Seal both"}
          </button>
          <button type="button" className={btn} disabled={!!busy} onClick={() => void sealHybrid()} data-testid="seal-hybrid-chain">
            {busy === "hybrid" ? "Asking…" : "Seal hybrid"}
          </button>
          <button type="button" className={btn} disabled={!!busy} onClick={() => void anchorEverything()} data-testid="anchor-everything">
            {busy === "everything" ? "Asking the chain…" : "Anchor everything"}
          </button>
        </div>
        <p className="mt-2 text-sm" data-testid="seal-row-reason">
          {analysis?.bundleDigest || (evidence?.patchDigest && /^sha384:/.test(evidence.patchDigest))
            ? "A reading is on this page. One seal press deploys one Preview contract for that digest. The explorer link appears on this row only after a transaction hash comes back. A hash is not permission to merge."
            : (status?.connected && selected) || (publicOwner.trim() && publicRepo.trim())
              ? "No reading yet. A seal press reads this repository first. If that read fails, nothing is sent. The refusal is this line."
              : "No repository and no reading. Seal classic, Seal new, Seal both, Seal hybrid, and Anchor everything are refused. Nothing is sent. Analyze first, or fill Owner and Repository."}
        </p>
        {([
          ["on-chain", "On-chain Midnight Preview"],
          ["classic", "Classic"],
          ["new", "New"],
          ["both", "Both"],
          ["hybrid", "Hybrid"],
        ] as const).map(([id, title]) => {
          const record = sealRecords[id];
          const paragraph = id === "on-chain" ? "" : sealOut[id];
          if (!record?.tx || !/^[0-9a-f]{64}$/.test(record.tx)) return null;
          return (
            <article key={id} className="mt-3 border border-line p-3" data-testid={`seal-card-${id}`}>
              <p className="font-mono text-xs tracking-widest text-muted uppercase">{title}</p>
              {paragraph ? <p className="mt-2 text-sm" data-testid={id === "on-chain" ? undefined : `seal-${id}-out`}>{paragraph}</p> : null}
              {analysis ? (
                <div className="mt-3 space-y-3 text-sm">
                  {groups.map(([category, name]) => {
                    const rows = (analysis.reports ?? []).flatMap((report) => (report.findings ?? []).filter((item) => item.category === category));
                    return (
                      <div key={`${id}-${category}`}>
                        <p className="font-mono text-xs tracking-widest text-muted uppercase">{name}</p>
                        {rows.length === 0 ? <p className="mt-1">None in this diff.</p> : (
                          <ul className="mt-1 list-disc pl-5">
                            {rows.slice(0, 8).map((item) => (
                              <li key={`${id}-${category}-${item.id}-${item.path}-${item.line ?? ""}`} className="mt-1">
                                {item.severity} {item.id} at {item.path || "this change"}{item.line ? `:${item.line}` : ""}. Seen: {item.evidence}.{item.exposure && item.exposure !== "n/a" ? ` Why it matters: ${item.exposure}.` : ""} {item.fix}{item.migration ? ` Next: ${item.migration}` : ""}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : <p className="mt-2 text-sm">No reading yet. Analyze first, then this comment can name the defects.</p>}
              <div className="mt-3 space-y-2 text-sm">
                {MIDNIGHT_TX_NOTE.split("\n").map((line) => (
                  line.endsWith(":")
                    ? <p key={line} className="font-mono text-xs tracking-widest text-muted uppercase">{line}</p>
                    : <p key={line}>{line}</p>
                ))}
              </div>
              {record?.tx ? (
                <p className="mt-2 break-all text-sm" data-testid={record.tx === chainTx?.tx ? "seat-tx" : undefined}>
                  <a className="underline" href={record.url || `https://midnight-preview.subscan.io/extrinsic/0x${record.tx}`}>Transaction {record.tx}</a>
                  {record.statement ? `. Statement ${record.statement}.` : ""}
                </p>
              ) : null}
              {record?.payload ? <pre className="mt-2 max-h-40 overflow-auto border border-line bg-paper p-2 font-mono text-[10px]">{record.payload}</pre> : null}
              <button type="button" className={`${btn} mt-3 bg-ink text-paper`} disabled={!!busy || !status?.connected || !record?.payload} onClick={() => void postComment(id)} data-testid={`post-comment-${id}`}>
                {busy === `comment-${id}` ? "Posting…" : "Post this comment"}
              </button>
            </article>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={`${btn} bg-ink text-paper`} disabled={!!busy || !allowanceOpen} onClick={() => approve("commit")}>
          {busy === "seat-onchain" ? "Recording…" : "Approve commit"}
        </button>
        <button type="button" className={btn} disabled={!!busy || !allowanceOpen} onClick={() => approve("pull-request")}>
          {busy === "seat-onchain" ? "Recording…" : "Approve pull request"}
        </button>
        <button type="button" className={btn} disabled={!!busy || !allowanceOpen} onClick={() => approve("merge-allowed")} data-testid="allow-merge">
          {busy === "seat-onchain" ? "Recording…" : `Allow merge — ${networkName("midnight")}`}
        </button>
      </div>
      <p className="mt-2 font-mono text-xs text-muted">
        Approve commit, Approve pull request, and Allow merge stay off until this report is PROPOSED. A held or denied report is not sent as an allowance. Publish GitHub check posts conclusion failure when the gate is held, and requests changes when a pull request is selected. GitHub blocks the merge only if this repository requires the check Q-VITRN Action Guard or approving reviews. This app cannot turn that requirement on.
      </p>
      <section className="mt-4 border border-ink bg-paper p-3" data-testid="action-guard-archive">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Archive · quantum-resistant</p>
        <h3 className="mt-1 font-serif text-2xl">One record per commit. Category-5 signed. Yours only.</h3>
        <p className="mt-2 text-sm">
          Each record is signed with a category-5 dual signature: ML-DSA-87 (NIST FIPS 204) and SLH-DSA-SHA2-256f (NIST FIPS 205). Both are at NIST security category 5. The patch text is never stored — only the digest, decision, and paths. There is no zero-knowledge proof; a ZK proof would hide the decision. This keeps the decision so a company can look it up. {"On Midnight the desk signs the 32-byte statement with its pinned ML-DSA-87 and SLH-DSA-SHA2-256f keys before anything is sent. The anchor deploys a Preview contract whose state is the seal JSON: statement, desk id, evidence digest, and both signature digests. Verify checks a seal against those keys only."}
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
            <dt className="font-mono text-xs text-muted">Midnight Preview transaction</dt>
            <dd>{chainTx?.tx ? <a className="underline" href={chainTx.url || `https://midnight-preview.subscan.io/extrinsic/0x${chainTx.tx}`}>Transaction {chainTx.tx}</a> : chainTx?.detail || "not anchored on Midnight Preview yet"}</dd>
            {chainTx?.payload ? <><dt className="font-mono text-xs text-muted">Seal JSON (contract state in this transaction)</dt><dd><pre className="max-h-32 overflow-auto font-mono text-[10px]">{chainTx.payload}</pre></dd></> : null}
            {chainTx?.statement ? <><dt className="font-mono text-xs text-muted">Statement</dt><dd className="break-all font-mono text-xs">{chainTx.statement}</dd></> : null}
            <dt className="font-mono text-xs text-muted">{networkName("midnight")}</dt>
            <dd>{`This ${networkName("midnight")} desk writes only this network. No other chain is called.`}</dd>
          </dl>
          <ul className="mt-3 divide-y divide-line border border-line">
            {evidence.files.map((file) => (
              <li key={file.path} className="flex items-start justify-between gap-3 px-3 py-2 font-mono text-xs">
                <span className="break-all">{file.path}</span>
                <span>{file.kind === "secret" ? "DENIED — prohibited path" : file.kind === "workflow" ? "HELD — maintainer approval required" : "ordinary"}{file.contentOmitted ? " · content not collected" : ""}</span>
              </li>
            ))}
          </ul>
          {commentSheet}
        </div>
      )}
    </section>
  );
}
