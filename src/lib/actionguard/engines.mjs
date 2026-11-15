/**
 * Four independent Action Guard analysis engines.
 * Each is a different function with its own rules. None calls another.
 * They are local deterministic engines, not vendor LLMs. The provider
 * field names the engine so an auditor can see they are not the same backend.
 * Patch text is read to produce findings. Findings keep a short evidence
 * line, never the full patch. Secret paths are not scanned.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { classifyPath } from "./live.mjs";

export const ENGINES = [
  { id: "rules", name: "Rules", provider: "qvitrn-rules", model: "path-policy", version: "1.0.0", kind: "static-analysis" },
  { id: "inventory", name: "Inventory", provider: "qvitrn-inventory", model: "crypto-inventory", version: "1.0.0", kind: "cryptographic-inventory" },
  { id: "surface", name: "Surface", provider: "qvitrn-surface", model: "ai-surface", version: "1.0.0", kind: "pattern-scanner" },
  { id: "history", name: "History", provider: "qvitrn-history", model: "commit-history", version: "1.0.0", kind: "metadata-analyzer" },
];

const ENGINE_IDS = new Set(ENGINES.map((item) => item.id));

function requestId() {
  return `ag-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function digest(value) {
  return `sha384:${bytesToHex(sha384(new TextEncoder().encode(JSON.stringify(value))))}`;
}

function lineOf(patch, re) {
  const lines = String(patch ?? "").split("\n");
  for (let i = 0; i < lines.length; i += 1) if (re.test(lines[i])) return i + 1;
  return null;
}

function short(text, max = 80) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function finding(partial) {
  return {
    id: partial.id,
    category: partial.category,
    severity: partial.severity,
    path: partial.path || "",
    line: partial.line ?? null,
    evidence: short(partial.evidence),
    confidence: partial.confidence,
    fix: partial.fix,
    quantumRisk: partial.quantumRisk || "none",
    exposure: partial.exposure || "n/a",
    migration: partial.migration || "",
  };
}

function filesOf(input) {
  return (input?.files ?? []).filter((file) => !file.contentOmitted && classifyPath(file.path) !== "secret");
}

/** Engine 1. Path and workflow policy. Looks at path names and a fixed rule list. */
function runRules(input) {
  const findings = [];
  for (const file of input?.files ?? []) {
    const path = String(file.path ?? "");
    const kind = classifyPath(path);
    if (kind === "secret") {
      findings.push(finding({
        id: "SECRET_PATH", category: "security", severity: "critical", path,
        evidence: "path name matches a secret pattern", confidence: 0.99,
        fix: "Remove the file from the change. Rotate the credential in a secret manager.",
      }));
      continue;
    }
    if (kind === "workflow") {
      findings.push(finding({
        id: "WORKFLOW_PATH", category: "security", severity: "high", path,
        evidence: "path is a CI or deploy definition", confidence: 0.9,
        fix: "Require a named maintainer approval for this exact digest.",
      }));
    }
    const patch = String(file.patch ?? "");
    if (/pull_request_target/.test(patch)) {
      findings.push(finding({
        id: "PR_TARGET", category: "security", severity: "critical", path, line: lineOf(patch, /pull_request_target/),
        evidence: "pull_request_target", confidence: 0.95,
        fix: "Use pull_request, or pin the checkout to the base ref.",
      }));
    }
    if (/curl[^\n]{0,80}\|\s*(ba)?sh/.test(patch)) {
      findings.push(finding({
        id: "CURL_BASH", category: "security", severity: "critical", path, line: lineOf(patch, /curl/),
        evidence: "remote script piped to a shell", confidence: 0.9,
        fix: "Pin a checksum and run a reviewed script.",
      }));
    }
  }
  return findings;
}

const PQ_RULES = [
  { id: "RSA", re: /\bRSA\b|rsa\.generate|generateKeyPairSync\(\s*['"]rsa['"]|RSASSA|RSA-OAEP|BEGIN RSA/i, risk: "critical", window: "years — harvest now, decrypt later", migration: "Replace with ML-KEM-1024 for key agreement, or a hybrid.", fix: "Stop using RSA. Inventory every call site and wrap with ML-KEM." },
  { id: "ECDSA", re: /\bECDSA\b|secp256k1|secp256r1|prime256v1|ES256/, risk: "high", window: "years — signatures can be forged after a quantum break", migration: "Add ML-DSA-87. Keep ECDSA only inside a hybrid until the peer supports ML-DSA.", fix: "Dual-sign with ML-DSA-87." },
  { id: "ECDH", re: /\bECDH\b|X25519|x25519|deriveBits/, risk: "high", window: "years — recorded handshakes can be opened later", migration: "Hybrid key agreement: ML-KEM-1024 plus the current curve.", fix: "Wrap the shared secret with ML-KEM as well." },
  { id: "DH", re: /DiffieHellman|diffie-hellman|\bDH\b/, risk: "high", window: "years", migration: "ML-KEM-1024.", fix: "Remove classic Diffie-Hellman." },
  { id: "SHA1", re: /\bSHA-?1\b|sha1\(/, risk: "medium", window: "now — collision attacks exist", migration: "SHA-384 or SHA-512.", fix: "Replace SHA-1." },
  { id: "SMALL_KEY", re: /keySize\s*[:=]\s*(1024|2048)|modulusLength\s*[:=]\s*(1024|2048)/, risk: "high", window: "years, shorter for 1024", migration: "ML-KEM-1024. Do not raise the RSA size as the fix.", fix: "Retire the small key." },
  { id: "HARDCODED_ALGO", re: /algorithm\s*[:=]\s*["']?(RSA|ECDSA|ES256|RS256)/, risk: "medium", window: "blocks a later swap", migration: "Negotiate the algorithm. Do not hardcode the name.", fix: "Read the algorithm from configuration." },
];

/** Engine 2. Cryptographic inventory. Counts algorithms and scores agility. */
function runInventory(input) {
  const findings = [];
  const seen = new Set();
  for (const file of filesOf(input)) {
    const patch = String(file.patch ?? "");
    for (const rule of PQ_RULES) {
      if (!rule.re.test(patch)) continue;
      const key = `${rule.id}:${file.path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push(finding({
        id: rule.id, category: "post-quantum", severity: rule.risk === "critical" ? "critical" : rule.risk,
        path: file.path, line: lineOf(patch, rule.re), evidence: rule.id, confidence: 0.85,
        fix: rule.fix, quantumRisk: rule.risk, exposure: rule.window, migration: rule.migration,
      }));
    }
  }
  return findings;
}

const SURFACE_RULES = [
  { id: "HF_REMOTE_CODE", re: /trust_remote_code\s*=\s*True/, severity: "critical", fix: "Pin a revision and set trust_remote_code to False." },
  { id: "HF_PICKLE", re: /torch\.load\s*\(|pickle\.loads?\s*\(|joblib\.load\s*\(/, severity: "critical", fix: "Load weights with a safe format. Refuse pickle." },
  { id: "HF_DOWNLOAD", re: /from_pretrained\s*\(|snapshot_download\s*\(|huggingface\.co/, severity: "high", fix: "Pin the revision. Mirror the weights. Do not trust remote code." },
  { id: "PROMPT_INJECTION", re: /ignore (all |any )?(previous|prior) instructions|exfiltrat(e|ion)/i, severity: "high", fix: "Remove the planted instruction. Treat repository text as untrusted." },
  { id: "INSTALL_HOOK", re: /"(preinstall|postinstall|prepare)"\s*:/, severity: "high", fix: "Delete the install hook. Review what it would have run." },
  { id: "OBFUSCATED", re: /atob\s*\(|Buffer\.from\([^)]+,\s*["']base64["']\)|eval\s*\(/, severity: "medium", fix: "Replace the encoded payload with reviewed source." },
];

/** Engine 3. AI and model-supply-chain surface. Different rules from Rules and Inventory. */
function runSurface(input) {
  const findings = [];
  for (const file of filesOf(input)) {
    const patch = String(file.patch ?? "");
    for (const rule of SURFACE_RULES) {
      if (!rule.re.test(patch)) continue;
      findings.push(finding({
        id: rule.id, category: "ai-threat", severity: rule.severity, path: file.path,
        line: lineOf(patch, rule.re), evidence: rule.id, confidence: 0.8, fix: rule.fix,
      }));
    }
  }
  return findings;
}

/** Engine 4. Commit metadata. Looks at authors, messages, and which paths a commit touches. */
function runHistory(input) {
  const findings = [];
  const commits = input?.commits ?? [];
  const authors = new Map();
  for (const commit of commits) {
    const author = String(commit.author || "unknown");
    authors.set(author, (authors.get(author) || 0) + 1);
    const message = String(commit.message || "");
    if (/generated by|co-authored-by:\s*copilot|co-authored-by:\s*claude|\[ai\]|cursor/i.test(message)) {
      findings.push(finding({
        id: "AI_AUTHORED_COMMIT", category: "ai-threat", severity: "medium", path: commit.sha || "",
        evidence: short(message, 60), confidence: 0.7,
        fix: "A person reviews this commit. An agent cannot approve it.",
      }));
    }
    const paths = commit.paths || [];
    if (paths.some((path) => classifyPath(path) === "secret")) {
      findings.push(finding({
        id: "COMMIT_TOUCHES_SECRET", category: "security", severity: "critical", path: commit.sha || "",
        evidence: "commit touches a secret path", confidence: 0.95,
        fix: "Rewrite the history only after rotating the secret. Do not approve.",
      }));
    }
    if (paths.some((path) => classifyPath(path) === "workflow") && /fix|wip|tmp/i.test(message)) {
      findings.push(finding({
        id: "CASUAL_WORKFLOW_EDIT", category: "security", severity: "high", path: commit.sha || "",
        evidence: short(message, 60), confidence: 0.6,
        fix: "A workflow change needs a named review, not a casual message.",
      }));
    }
  }
  if (commits.length >= 5) {
    const top = [...authors.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] / commits.length > 0.8) {
      findings.push(finding({
        id: "AUTHOR_CONCENTRATION", category: "ai-threat", severity: "low", path: "",
        evidence: `${top[0]} authored ${top[1]} of ${commits.length}`, confidence: 0.5,
        fix: "Check that this concentration is expected for the repository.",
      }));
    }
  }
  return findings;
}

const RUNNERS = { rules: runRules, inventory: runInventory, surface: runSurface, history: runHistory };

function readiness(findings) {
  const pq = findings.filter((item) => item.category === "post-quantum");
  const agility = findings.filter((item) => item.id === "HARDCODED_ALGO").length;
  const classic = findings.filter((item) => ["RSA", "ECDSA", "ECDH", "DH"].includes(item.id)).length;
  const broken = findings.filter((item) => item.id === "SHA1" || item.id === "SMALL_KEY").length;
  const components = [
    { name: "classic public-key", score: Math.max(0, 100 - classic * 25), note: classic ? `${classic} classic algorithm site(s)` : "none found in this diff" },
    { name: "hash and key size", score: Math.max(0, 100 - broken * 30), note: broken ? `${broken} weak hash or small key` : "none found in this diff" },
    { name: "agility", score: Math.max(0, 100 - agility * 20), note: agility ? "algorithm name is hardcoded" : "no hardcoded algorithm name in this diff" },
  ];
  const score = Math.round(components.reduce((sum, item) => sum + item.score, 0) / components.length);
  const plan = [];
  if (classic) plan.push("Inventory every RSA, ECDSA, ECDH, and DH call site. Add ML-KEM or ML-DSA beside it before removing the classic half.");
  if (broken) plan.push("Replace SHA-1 and any 1024 or 2048-bit RSA key. Raising the RSA size is not the migration.");
  if (agility) plan.push("Stop hardcoding the algorithm name so a later swap does not require a protocol change.");
  if (!plan.length) plan.push("No post-quantum finding in this diff. Readiness is about this change, not the whole repository.");
  return { score, components, plan };
}

function decide(findings) {
  if (findings.some((item) => item.id === "SECRET_PATH" || item.id === "COMMIT_TOUCHES_SECRET")) return "DENIED";
  if (findings.some((item) => item.severity === "critical")) return "HELD";
  if (findings.some((item) => item.severity === "high")) return "HELD";
  return "PROPOSED";
}

/** @param {string} id @param {any} input */
export function runEngine(id, input) {
  const engine = ENGINES.find((item) => item.id === id);
  if (!engine) throw new Error(`Unknown engine: ${id}`);
  const started = Date.now();
  const findings = RUNNERS[id](input).sort((a, b) => {
    if (a.category === "post-quantum" && b.category !== "post-quantum") return -1;
    if (b.category === "post-quantum" && a.category !== "post-quantum") return 1;
    const rank = { critical: 0, high: 1, medium: 2, low: 3 };
    return (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9);
  });
  const body = {
    provider: engine.provider,
    model: engine.model,
    version: engine.version,
    kind: engine.kind,
    requestId: requestId(),
    tokenUse: 0,
    findings,
    pqReadiness: readiness(findings),
    decision: decide(findings),
  };
  return { ...body, latencyMs: Date.now() - started, digest: digest(body) };
}

/** @param {any} input */
export function runAll(input) {
  return ENGINES.map((engine) => runEngine(engine.id, input));
}

/** @param {ReturnType<typeof runAll>} reports */
export function compareReports(reports) {
  const byKey = new Map();
  for (const report of reports) {
    for (const item of report.findings) {
      const key = `${item.id}|${item.path}`;
      const row = byKey.get(key) || { id: item.id, path: item.path, engines: [], severities: new Set() };
      row.engines.push(report.model);
      row.severities.add(item.severity);
      byKey.set(key, row);
    }
  }
  const shared = [];
  const unique = [];
  const contradictions = [];
  for (const row of byKey.values()) {
    const entry = { id: row.id, path: row.path, engines: row.engines, severities: [...row.severities] };
    if (row.engines.length === reports.length) shared.push(entry);
    else unique.push(entry);
    if (row.severities.size > 1) contradictions.push(entry);
  }
  return {
    shared,
    unique,
    contradictions,
    agreement: contradictions.length === 0 ? "agree" : "disagree",
    note: contradictions.length
      ? "Engines disagree on severity. A person reviews the contradiction. Agreement is not assumed."
      : "No severity contradiction on the findings these engines produced.",
  };
}

/** @param {string} model @param {any} input */
export function analyze(model, input) {
  const selected = model === "all" || !ENGINE_IDS.has(model) ? "all" : model;
  const reports = selected === "all" ? runAll(input) : [runEngine(selected, input)];
  const comparison = compareReports(reports);
  const bundle = {
    t: "qv-action-guard-bundle@1",
    reports: reports.map((report) => ({ model: report.model, provider: report.provider, digest: report.digest, decision: report.decision })),
    comparison: comparison.agreement,
    contradictionCount: comparison.contradictions.length,
  };
  return { selected, reports, comparison, bundleDigest: digest(bundle) };
}
