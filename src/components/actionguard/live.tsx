import { useEffect, useState } from "react";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { DeskNotices, publishDeskNotice } from "@/components/actionguard/desk-notices";
import { midnightWalletConnected, submitAnchorFromWallet } from "@/components/qvitrn/midnight-wallet";
import { useSeat } from "@/components/qvitrn/seat-bar";
import { noticeId } from "@/lib/actionguard/notices.mjs";

type Finding = { id?: string; path?: string; line?: number | string };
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


function midnightStatement(parts: string[]) {
  return bytesToHex(sha256(new TextEncoder().encode(["qvitrn/midnight-action-guard@1", ...parts].join("\n"))));
}

function buildAnchorPayload(model: string, source: { repository?: string; decision?: string; head?: string; digest?: string }, deskId: string) {
  return JSON.stringify({
    v: "qv-action-guard-anchor@1",
    model,
    kind: "seal",
    deskId: deskId || "desk",
    evidenceDigest: source.digest || "sha384:none",
    repository: source.repository || "unknown",
    pullRequest: null,
    baseCommit: source.head || "",
    headCommit: source.head || "",
    patchDigest: source.digest || "",
    decision: source.decision || "PROPOSED",
    reasons: ["POLICY_ALLOW"],
    policy: "private-policy@private-policy-desk",
    sealedAt: new Date().toISOString(),
  });
}

export function LiveRepository({ deskId = "", onEvidence }: { deskId?: string; onEvidence?: (evidence: Evidence) => void }) {
  const seat = useSeat();
  const hederaSeat = seat.chain === "hedera";
  const midnightSeat = seat.chain === "midnight";
  const localSeat = !hederaSeat && !midnightSeat;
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
  const [verifyText, setVerifyText] = useState("");
  const [sealOut, setSealOut] = useState<Record<string, string>>({});
  const [anchorChain, setAnchorChain] = useState<"midnight" | "hedera" | "none">(midnightSeat ? "midnight" : hederaSeat ? "hedera" : "none");
  const [midnightTx, setMidnightTx] = useState<{ tx?: string; url?: string; statement: string; detail: string; payload?: string } | null>(null);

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
        ? { op: "analyze", kind, model: "all", ...target() }
        : { op: "analyze", kind, model: "all", owner: publicOwner.trim(), repo: publicRepo.trim(), base: base || "main", head, pullNumber: pullNumber ? Number(pullNumber) : null, intent: "" };
      const body = await call(payload);
      const report = body as Analysis;
      setAnalysis(report);
      setVerifyText("");
      setSealOut({});
      const count = report.reports?.length ?? 0;
      const gate = report.consensus?.blockMerge ? "Merge gate held." : "Merge gate clear. This is not a merge.";
      const agree = report.comparison?.agreement;
      setNote(`${count} engine report${count === 1 ? "" : "s"}. ${agree === "disagree" ? "Engines disagree — a person reviews." : "No severity contradiction."} ${gate} Category-5 pair is on the bundle. Classic, Both, and Hybrid are not submitted until you seal them.`);
    });
  }

  function writeSeal(id: "classic" | "new" | "both" | "hybrid", paragraph: string) {
    setSealOut((current) => ({ ...current, [id]: paragraph }));
  }

  function clip(value: unknown, size = 20) {
    const text = String(value ?? "");
    return text.length <= size ? text : `${text.slice(0, size)}…`;
  }

  function quantumHits(report: Analysis | null) {
    const inventory = (report?.reports ?? []).find((item) => item.model === "crypto-inventory");
    const hits = (inventory?.findings ?? []).slice(0, 4).map((item) => `${item.id} at ${item.path || "the change"}${item.line ? `:${item.line}` : ""}`);
    return hits.length ? hits.join("; ") : "no classical algorithm in this diff";
  }

  async function verifyBundle() {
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
        ? `Verify rechecked the report signature over ${bundleDigest}. Repository ${repository || "unknown"}. Head ${clip(headSha, 12) || "not named"}. ML-DSA-87 ${ml}. SLH-DSA-SHA2-256f ${slh}. The pair matches this bundle.`
        : `Verify refused ${bundleDigest}. ML-DSA-87 ${ml}. SLH-DSA-SHA2-256f ${slh}. ${body.detail || "The pair does not match."}`);
    });
  }

  async function signSubject(mode: "new" | "both" | "hybrid", ledger: string) {
    if (!analysis) throw new Error("No report is loaded.");
    const current = analysis;
    const { createCat5Signer, makeCat5, verifyCat5 } = await import("@/lib/models/models.mjs");
    const signer = createCat5Signer();
    const subject = {
      v: `qv-ag-${mode}@1`,
      bundle: current.bundleDigest,
      repository: current.repository || "",
      decision: current.consensus?.decision || "",
      head: current.headSha || "",
      ledger,
    };
    const pair = makeCat5(signer, subject);
    const checked = verifyCat5(pair, signer.trust, subject);
    return { subject, pair, checked };
  }


  async function submitSelected(statement: string, label: string, payload?: string) {
    if (anchorChain === "none") {
      return { ok: false, tx: "", url: "", detail: "No chain is selected. The record stays in this browser. Hedera was not called." };
    }
    if (anchorChain === "midnight" || (midnightSeat && anchorChain !== "hedera")) {
      if (midnightWalletConnected()) {
        try {
          const sent = await submitAnchorFromWallet(statement);
          if (sent.ok && sent.tx) return { ok: true, tx: sent.tx, url: sent.url || "", detail: "Browser wallet authorized the Preview transfer. Hedera was not called." };
        } catch {
          /* desk wallet next */
        }
      }
      let dustSnapshot = "";
      try { dustSnapshot = sessionStorage.getItem("qvitrn-midnight-dust") || ""; } catch { /* private mode */ }
      let last = { ok: false, tx: "", url: "", detail: "Midnight did not return a hash." };
      for (let pass = 0; pass < 4; pass += 1) {
        let response: Response;
        try {
          response = await fetch("/api/rail", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: "anchor", chain: "midnight", seat: "1", kind: "action-guard", label, digest: statement, amount: 1, payload, dustSnapshot: dustSnapshot || undefined }),
          });
        } catch {
          last = { ok: false, tx: "", url: "", detail: "The desk lost the Midnight request before a hash came back. Press the button again." };
          continue;
        }
        const body = (await response.json()) as { ok?: boolean; tx?: string; url?: string; detail?: string; dustSnapshot?: string; applied?: string; target?: string };
        if (body.dustSnapshot) {
          dustSnapshot = body.dustSnapshot;
          try { sessionStorage.setItem("qvitrn-midnight-dust", dustSnapshot); } catch { /* quota */ }
        }
        last = { ok: Boolean(body.ok && body.tx), tx: body.tx || "", url: body.url || "", detail: body.detail || "Midnight did not return a hash. Hedera was not called." };
        if (last.ok || !body.dustSnapshot) return last;
        setNote(`Midnight fee cursor ${body.applied || "?"} of ${body.target || "?"}. Continuing. Hedera was not called.`);
      }
      return last;
    }
    const response = await fetch("/api/rail", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "anchor", chain: "hedera", seat: "3", kind: "action-guard", label, digest: statement, amount: 1, payload }),
    });
    const body = (await response.json()) as { ok?: boolean; tx?: string; url?: string; detail?: string };
    return { ok: Boolean(body.ok && body.tx), tx: body.tx || "", url: body.url || "", detail: body.detail || "Hedera did not return a hash. Midnight was not called." };
  }

  function sourceOf(tag: string) {
    if (analysis?.bundleDigest) return { repository: analysis.repository || "", decision: analysis.consensus?.decision || "", digest: analysis.bundleDigest, head: analysis.headSha || "" };
    if (evidence?.patchDigest) return { repository: `${evidence.owner}/${evidence.repository}`, decision: evidence.decision, digest: evidence.patchDigest, head: evidence.headCommitSha };
    return { repository: publicOwner && publicRepo ? `${publicOwner}/${publicRepo}` : "action-guard", decision: tag, digest: midnightStatement([tag, deskId, String(Date.now())]), head: "" };
  }

  async function sealClassic() {
    await run("classic", async () => {
      const source = sourceOf("classic");
      const statement = midnightStatement([source.repository, source.decision, source.head, source.digest, "classic"]);
      const payload = buildAnchorPayload("classic", source, deskId);
      const sent = await submitSelected(statement, "classic", payload);
      setMidnightTx(anchorChain === "midnight" ? { tx: sent.tx, url: sent.url, statement, detail: sent.detail, payload } : midnightTx);
      writeSeal("classic", `Classic for ${source.repository || "this desk"}, decision ${source.decision || "unset"}. Statement ${statement}. ${sent.ok ? `Transaction ${sent.tx}.` : "No transaction hash."} ${sent.detail}`);
    });
  }

  async function sealNew() {
    await run("new", async () => {
      if (!analysis?.bundleDigest) {
        writeSeal("new", "New has no report. Analyze first.");
        return;
      }
      const source = sourceOf("new");
      const statement = midnightStatement([source.repository, source.decision, source.head, source.digest, "new"]);
      const payload = buildAnchorPayload("new", source, deskId);
      const sent = await submitSelected(statement, "new", payload);
      if (anchorChain === "midnight") setMidnightTx({ tx: sent.tx, url: sent.url, statement, detail: sent.detail, payload });
      const signed = await signSubject("new", sent.tx || "");
      const reports = analysis.reports || [];
      const inv = reports.find((r) => r.model === "inventory");
      writeSeal("new", `New signed ${analysis.bundleDigest} for ${analysis.repository || "this repository"}, decision ${analysis.consensus?.decision || "unset"}, head ${clip(analysis.headSha, 12) || "unset"}. Inventory findings: ${inv?.findings?.length ?? 0}. ML-DSA-87 ${signed.checked.ok ? "verifies" : "refused"}, signature ${clip(signed.pair.mlDsa87.value, 16)}. SLH-DSA-SHA2-256f ${signed.checked.ok ? "verifies" : "refused"}, signature ${clip(signed.pair.slhDsa.value, 16)}. ${sent.ok ? `Transaction ${sent.tx}.` : "No transaction hash."} ${sent.detail} ${signed.checked.detail}`);
    });
  }

  async function sealBoth() {
    await run("both", async () => {
      const source = sourceOf("both");
      const statement = midnightStatement([source.repository, source.decision, source.head, source.digest, "both"]);
      const payload = buildAnchorPayload("both", source, deskId);
      const sent = await submitSelected(statement, "both", payload);
      if (anchorChain === "midnight") setMidnightTx({ tx: sent.tx, url: sent.url, statement, detail: sent.detail, payload });
      let signedNote = "";
      if (analysis?.bundleDigest) {
        const signed = await signSubject("both", sent.tx || "");
        signedNote = ` ML-DSA-87 ${signed.checked.ok ? "verifies" : "refused"} (${clip(signed.pair.mlDsa87.value, 16)}). SLH-DSA-SHA2-256f ${signed.checked.ok ? "verifies" : "refused"} (${clip(signed.pair.slhDsa.value, 16)}).`;
      }
      writeSeal("both", `Both for ${source.repository || "this desk"}. Statement ${statement}. ${sent.ok ? `Transaction ${sent.tx}.` : "No transaction hash."} ${sent.detail}${signedNote}`);
    });
  }

  async function sealHybrid() {
    await run("hybrid", async () => {
      const source = sourceOf("hybrid");
      const statement = midnightStatement([source.repository, source.decision, source.head, source.digest, "hybrid"]);
      const payload = buildAnchorPayload("hybrid", source, deskId);
      const sent = await submitSelected(statement, "hybrid", payload);
      if (anchorChain === "midnight") setMidnightTx({ tx: sent.tx, url: sent.url, statement, detail: sent.detail, payload });
      let signedNote = "";
      if (analysis?.bundleDigest) {
        const signed = await signSubject("hybrid", sent.tx || "");
        signedNote = ` The category-5 subject names ${signed.subject.ledger || "no ledger id"}. ML-DSA-87 ${signed.checked.ok ? "verifies" : "refused"} (${clip(signed.pair.mlDsa87.value, 16)}). SLH-DSA-SHA2-256f ${signed.checked.ok ? "verifies" : "refused"} (${clip(signed.pair.slhDsa.value, 16)}).`;
      }
      writeSeal("hybrid", `Hybrid for ${source.repository || "this desk"}. Statement ${statement}. ${sent.ok ? `Transaction ${sent.tx}.` : "No transaction hash."} ${sent.detail}${signedNote}`);
    });
  }

  async function anchorEverything() {
    await run("everything", async () => {
      const source = sourceOf("everything");
      const statement = midnightStatement([source.repository, source.decision, source.head, source.digest, "classic", "both", "hybrid"]);
      const payload = buildAnchorPayload("everything", source, deskId);
      const sent = await submitSelected(statement, "everything", payload);
      if (anchorChain === "midnight") setMidnightTx({ tx: sent.tx, url: sent.url, statement, detail: sent.detail, payload });
      const line = `Everything for ${source.repository || "this desk"}. One chain record covers classic, both, and hybrid. Statement ${statement}. ${sent.ok ? `Transaction ${sent.tx}.` : "No transaction hash."} ${sent.detail}`;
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

  async function onChainMidnight(label = "on-chain") {
    const source = sourceOf(label);
    await run("midnight-onchain", async () => {
      const statement = midnightStatement([source.repository, source.decision, source.head, source.digest, label]);
      const payload = buildAnchorPayload(label, source, deskId);
      const sent = await submitSelected(statement, label, payload);
      setMidnightTx({ tx: sent.tx, url: sent.url, statement, detail: sent.detail, payload });
      setNote(sent.ok ? `Midnight Preview transaction ${sent.tx}. Statement ${statement}. Hedera was not called.` : `Midnight did not produce a transaction. ${sent.detail}`);
    });
  }

  async function approve(kind: "commit" | "pull-request" | "merge-allowed") {
    if (anchorChain === "midnight") {
      await onChainMidnight(kind);
      return;
    }
    if (kind === "merge-allowed" && anchorChain === "none") {
      setNote("No chain is selected. The allowance stays in this browser. Hedera was not called.");
      return;
    }
    await run(kind, async () => {
      const connected = Boolean(status?.connected && selected);
      const payload = connected
        ? { op: "approve-report", kind, model: "all", ...target() }
        : {
            op: "approve-report",
            kind,
            model: "all",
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
      <section className="mt-4 border border-ink p-3" data-testid="desk-engines">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Four engines · always on</p>
        <p className="mt-2 text-sm">Every check runs all four independent engines (v1.4 advanced patterns). They do not call each other. Verify this bundle checks the report. Each seal below does its own post-quantum or ledger work and keeps its own paragraph built from this run’s numbers.</p>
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
      <p className="mt-2 font-mono text-xs text-muted">
        Permissions: contents read, pull requests write (a review only when you press Approve), checks write, metadata read. Secrets, administration, deployments, and merge are not requested. The app key is stored for this desk for 30 days so the hour-long GitHub token can be renewed without a disconnect.
      </p>
      <p className="mt-2 text-sm">
        Privacy: the passphrase and the sealed desk stay in this browser. The GitHub key is an httpOnly cookie named for this desk. Secret patch text is dropped before it is hashed. {midnightSeat ? "This Midnight desk authorizes one Preview tNIGHT transfer of the statement. It does not write a Hedera topic." : localSeat ? "This seat keeps the decision in this browser. A topic write is not part of this desk." : "The topic receives the decision, digests, threat counts, and approval kind. It does not receive source text or the category-5 signatures."}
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
        <button type="button" className={btn} disabled={!evidence} onClick={download}>
          Download evidence JSON
        </button>
        <button type="button" className={btn} disabled={!!busy || (!status?.connected && !(publicOwner.trim() && publicRepo.trim()))} onClick={loadArchive}>
          {busy === "archive" ? "Loading archive…" : "Load this desk's archive"}
        </button>
      </div>
      <div className="mt-4 border border-ink p-3" data-testid="anchor-chain">
        <p className="font-mono text-xs tracking-widest text-seal uppercase">Anchor chain</p>
        <p className="mt-2 text-sm">Pick the chain before recording. Midnight never writes a Hedera topic. Hedera never pretends to be a Preview transfer.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {([
            ["midnight", "Midnight Preview"],
            ["hedera", "Hedera testnet"],
            ["none", "Browser only"],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`${btn} ${anchorChain === id ? "bg-ink text-paper" : ""}`}
              onClick={() => setAnchorChain(id)}
              data-testid={`anchor-chain-${id}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={`${btn} bg-ink text-paper`} disabled={!!busy} onClick={() => void onChainMidnight()} data-testid="onchain-midnight">
            {busy === "midnight-onchain" ? "Asking Midnight…" : "On-chain Midnight"}
          </button>
          <button type="button" className={btn} disabled={!!busy} onClick={() => void sealClassic()} data-testid="seal-classic-chain">
            {busy === "classic" ? "Asking…" : "Seal classic"}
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
        <p className="mt-2 font-mono text-xs text-muted">These buttons work on this desk and on a public read. Classic, both, and hybrid each ask the chain you picked. Anchor everything covers all three in one record. Midnight never writes a Hedera topic. A Compact commit still needs a proof server on loopback.</p>
        {sealOut.classic || sealOut.both || sealOut.hybrid ? (
          <div className="mt-2 space-y-1 text-sm">
            {sealOut.classic ? <p data-testid="seal-classic-out">{sealOut.classic}</p> : null}
            {sealOut.both ? <p data-testid="seal-both-out">{sealOut.both}</p> : null}
            {sealOut.hybrid ? <p data-testid="seal-hybrid-out">{sealOut.hybrid}</p> : null}
          </div>
        ) : null}
        {midnightTx ? (
          <div className="mt-2 break-all text-sm" data-testid="midnight-tx">
            <p>
              Midnight {midnightTx.tx ? <a className="underline" href={midnightTx.url || `https://midnight-preview.subscan.io/extrinsic/0x${midnightTx.tx}`}>transaction {midnightTx.tx}</a> : "did not return a hash"}. Statement {midnightTx.statement}. {midnightTx.detail}
            </p>
            {midnightTx.payload ? (
              <pre className="mt-2 max-h-48 overflow-auto border border-line bg-paper p-2 font-mono text-[10px]">{midnightTx.payload}</pre>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={`${btn} bg-ink text-paper`} disabled={!!busy || (anchorChain !== "midnight" && !(status?.connected && selected && base && head) && !(publicOwner.trim() && publicRepo.trim()))} onClick={() => approve("commit")}>
          {busy === "commit" ? "Filing commit report…" : "Approve commit"}
        </button>
        <button type="button" className={btn} disabled={!!busy || (anchorChain !== "midnight" && !(status?.connected && selected && base && head) && !(publicOwner.trim() && publicRepo.trim()))} onClick={() => approve("pull-request")}>
          {busy === "pull-request" ? "Filing pull request report…" : "Approve pull request"}
        </button>
        <button type="button" className={btn} disabled={!!busy || (anchorChain !== "midnight" && !(status?.connected && selected && base && head) && !(publicOwner.trim() && publicRepo.trim()))} onClick={() => approve("merge-allowed")} data-testid="allow-merge">
          {busy === "merge-allowed" || busy === "midnight-onchain" ? "Recording…" : anchorChain === "midnight" ? "Allow merge — Midnight Preview" : anchorChain === "none" ? "Allow merge — browser only" : "Allow merge — Hedera topic"}
        </button>
      </div>
      <p className="mt-2 font-mono text-xs text-muted">
        Read public repository needs only an owner and a name. Publish GitHub check needs a connected repository with a base and a head. Approve commit signs the report in this browser. Allow merge uses the chain you picked above. On Midnight it asks for a Preview transfer and does not write a Hedera topic. On Hedera it writes the topic. Browser only keeps the record here. A secret path and a critical finding refuse the allowance.
      </p>
      {analysis && (
        <section className="mt-4 border border-ink p-3" data-testid="analysis-reports">
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Draft · four readings, one bundle</p>
          <h3 className="mt-1 font-serif text-2xl">{analysis.consensus?.blockMerge ? "Gate held." : "Gate clear."}</h3>
          <p className="mt-2 text-sm">{analysis.consensus?.draft?.paragraph}</p>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {(analysis.consensus?.draft?.points ?? []).map((line: string) => (
              <li key={line} className="mt-1">{line}</li>
            ))}
          </ul>
          <p className="mt-3 font-mono text-xs">Bundle {analysis.bundleDigest}</p>
          <p className="mt-1 text-sm">ML-DSA-87 {analysis.signature?.mlDsa87?.status || "not signed"}. SLH-DSA-SHA2-256f {analysis.signature?.slhDsa?.status || "not signed"}.</p>
          <div className="mt-3">
            <button type="button" className={btn} disabled={!!busy} onClick={verifyBundle} data-testid="verify-bundle">Verify this bundle</button>
            {verifyText ? <p className="mt-2 text-sm" data-testid="verify-text">{verifyText}</p> : null}
          </div>
          <div className="mt-4 space-y-3" data-testid="seal-once">
            {([
              ["classic", "Seal classic", sealClassic],
              ["new", "Seal new", sealNew],
              ["both", "Seal both", sealBoth],
              ["hybrid", "Seal hybrid", sealHybrid],
            ] as const).map(([id, label, action]) => (
              <div key={id} className="border border-line px-3 py-2" data-testid={`seal-${id}`}>
                <button type="button" className={btn} disabled={!!busy} onClick={action}>{busy === id ? "Working…" : label}</button>
                {sealOut[id] ? <p className="mt-2 text-sm">{sealOut[id]}</p> : null}
              </div>
            ))}
            <button type="button" className={btn} onClick={downloadAnalysis}>Download analysis JSON</button>
          </div>
          <ul className="mt-4 space-y-4">
            {(analysis.reports ?? []).map((report) => (
              <li key={report.requestId} className="list-none border-t border-line pt-3">
                <p className="font-serif text-lg">{report.name || report.model} · {report.decision}</p>
                <p className="mt-1 text-sm">{report.brief?.paragraph}</p>
                {report.model === "crypto-inventory" ? (
                  <p className="mt-1 font-mono text-xs text-muted">Post-quantum readiness {report.pqReadiness?.score}/100 on this diff.</p>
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
      <section className="mt-4 border border-ink bg-paper p-3" data-testid="action-guard-archive">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Archive · quantum-resistant</p>
        <h3 className="mt-1 font-serif text-2xl">One record per commit. Category-5 signed. Yours only.</h3>
        <p className="mt-2 text-sm">
          Each record is signed with a category-5 dual signature: ML-DSA-87 (NIST FIPS 204) and SLH-DSA-SHA2-256f (NIST FIPS 205). These resist known quantum attacks at the highest NIST level. The patch text is never stored — only the digest, decision, and paths. There is no zero-knowledge proof; a ZK proof would hide the decision. This keeps the decision so a company can look it up. {midnightSeat ? "On Midnight the signed record stays in this browser. The optional anchor is a Preview transfer of a 32-byte statement." : localSeat ? "On this seat the signed record stays in this browser." : "The topic is the ordered log. A database, when DATABASE_URL is set, is the years-long index. Writing is opt-in because the ledger is public and permanent."}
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
            <dt className="font-mono text-xs text-muted">Midnight transfer</dt>
            <dd>{midnightTx?.tx ? <a className="underline" href={midnightTx.url || `https://midnight-preview.subscan.io/extrinsic/0x${midnightTx.tx}`}>Transaction {midnightTx.tx}</a> : "not anchored on Midnight"}</dd>
            {midnightTx?.payload ? <><dt className="font-mono text-xs text-muted">Payload in remark</dt><dd><pre className="max-h-32 overflow-auto font-mono text-[10px]">{midnightTx.payload}</pre></dd></> : null}
            {midnightTx?.statement ? <><dt className="font-mono text-xs text-muted">Midnight statement</dt><dd className="break-all font-mono text-xs">{midnightTx.statement}</dd></> : null}
            <dt className="font-mono text-xs text-muted">{anchorChain === "hedera" ? "Hedera topic" : "Other chain"}</dt>
            <dd>{anchorChain === "hedera" && evidence.chainAnchor ? <a className="underline" href={evidence.chainAnchor.transactionUrl}>Transaction {evidence.chainAnchor.transactionId}</a> : "Hedera was not used for this record"}</dd>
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
