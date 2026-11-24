// @ts-nocheck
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
  { id: "rules", name: "Rules", provider: "qvitrn-rules", model: "path-policy", version: "1.4.0", kind: "static-analysis" },
  { id: "inventory", name: "Inventory", provider: "qvitrn-inventory", model: "crypto-inventory", version: "1.4.0", kind: "cryptographic-inventory" },
  { id: "surface", name: "Surface", provider: "qvitrn-surface", model: "ai-surface", version: "1.4.0", kind: "pattern-scanner" },
  { id: "history", name: "History", provider: "qvitrn-history", model: "commit-history", version: "1.4.0", kind: "metadata-analyzer" },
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

function draftLine(item) {
  const flags = [];
  if (item.severity === "critical") flags.push("RED FLAG");
  if (item.severity === "high") flags.push("HIGH");
  if (item.category === "privacy") flags.push("PRIVACY");
  const flag = flags.length ? flags.join(" · ") + " " : "";
  const think = item.evidence ? `Observed: ${item.evidence}. ` : "";
  const solid = item.fix || "A person must review this before any seal.";
  return `${flag}${item.id} on ${item.path || "change"}: ${think}${solid}`;
}

function finding(partial) {
  const base = {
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
  return { ...base, draft: draftLine(base) };
}

function filesOf(input) {
  return (input?.files ?? []).filter((file) => !file.contentOmitted && classifyPath(file.path) !== "secret");
}

/** Added diff lines only. Context lines are not findings. */
function added(patch) {
  return String(patch ?? "")
    .split("\n")
    .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
    .map((line) => line.slice(1))
    .join("\n");
}

export const SEAL_MODES = [
  { id: "classic", name: "Classic", does: "Write this digest to Hedera. No category-5 pair on that write." },
  { id: "new", name: "New", does: "Sign this digest with ML-DSA-87 and SLH-DSA-SHA2-256f. Hedera is not written." },
  { id: "both", name: "Both", does: "Category-5 pair here, and the same digest on Hedera. Both halves must succeed." },
  { id: "hybrid", name: "Hybrid", does: "Hedera record first. The category-5 message then names that record. Either half missing fails." },
];

function sealsFor(engineId, engineDigest) {
  return {
    classic: {
      id: "classic",
      does: SEAL_MODES[0].does,
      subject: { v: "qv-ag-classic@1", engine: engineId, digest: engineDigest },
      ledger: true,
      category5: false,
      submitted: false,
      ok: false,
      status: "ready",
      detail: "Classic subject is ready. It is not a Hedera transaction until you anchor it.",
    },
    new: {
      id: "new",
      does: SEAL_MODES[1].does,
      subject: { v: "qv-ag-new@1", engine: engineId, digest: engineDigest },
      ledger: false,
      category5: true,
      ok: null,
      status: "pending-signature",
      detail: "New signs this digest inside the bundle. Hedera is not written.",
    },
    both: {
      id: "both",
      does: SEAL_MODES[2].does,
      subject: { v: "qv-ag-both@1", engine: engineId, digest: engineDigest },
      ledger: true,
      category5: true,
      bound: false,
      ok: false,
      status: "incomplete",
      detail: "Both needs the category-5 pair and a separate Hedera record of the same digest.",
    },
    hybrid: {
      id: "hybrid",
      does: SEAL_MODES[3].does,
      subject: { v: "qv-ag-hybrid@1", engine: engineId, digest: engineDigest, ledgerRef: null },
      ledger: true,
      category5: true,
      bound: true,
      ok: false,
      status: "refused",
      detail: "Hybrid fails closed. No ledger sequence is named by the category-5 message.",
    },
  };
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
    const text = added(patch);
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
    if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(text)) {
      findings.push(finding({
        id: "PRIVATE_KEY_BLOCK", category: "security", severity: "critical", path, line: lineOf(patch, /PRIVATE KEY/),
        evidence: "private key block in a non-secret path", confidence: 0.98,
        fix: "Remove the key from the change and rotate it. A secret path is denied; this one was not named like a secret.",
      }));
    }
    if (/\bAKIA[0-9A-Z]{16}\b|\bghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/.test(text)) {
      findings.push(finding({
        id: "LIVE_TOKEN", category: "security", severity: "critical", path, line: lineOf(patch, /AKIA|ghp_|github_pat_/),
        evidence: "cloud or GitHub token shape", confidence: 0.9,
        fix: "Revoke the token. Do not commit a replacement in the same file.",
      }));
    }
    for (const rule of FORMAL_RULES) {
      if (!rule.re.test(text)) continue;
      findings.push(finding({
        id: rule.id, category: "security", severity: rule.severity, path, line: lineOf(patch, rule.re),
        evidence: rule.evidence, confidence: rule.confidence, fix: rule.fix,
      }));
    }
  }
  return findings;
}

const FORMAL_RULES = [
  { id: "EVAL_EXEC", re: /\beval\s*\(|new\s+Function\s*\(|\bexec\s*\(|os\.system\s*\(|child_process|subprocess\.(run|Popen|call)\s*\(/, severity: "critical", evidence: "dynamic execution", confidence: 0.9, fix: "Remove eval, exec, and shell launch. Call a reviewed function." },
  { id: "SHELL_TRUE", re: /shell\s*=\s*True|\/bin\/(ba)?sh\b/, severity: "high", evidence: "shell execution", confidence: 0.85, fix: "Run a fixed argv. Do not pass a shell." },
  { id: "WRITE_ALL", re: /permissions:\s*write-all/, severity: "high", evidence: "workflow token can write everything", confidence: 0.9, fix: "Drop to contents: read, or the one permission the job needs." },
  { id: "AUTH_BYPASS", re: /if\s*\(\s*true\s*\)|if\s+True\s*:|skip_auth|auth\s*:\s*false|verify\s*=\s*False|bypass(Auth|Authorization)/, severity: "critical", evidence: "authorization check is forced open", confidence: 0.8, fix: "Restore the real check. A constant true is not an authorization proof." },
  { id: "SQLI_PATTERN", re: /execute\s*\(\s*f?["'`][^"'`]*(SELECT|INSERT|UPDATE|DELETE)[^"'`]*\{|query\s*\(\s*`[^`]*\$\{|["'`]\s*SELECT\b[^"'`]*["'`]\s*\+/, severity: "critical", evidence: "query built from untrusted text", confidence: 0.75, fix: "Use a bound parameter. Do not concatenate the query." },
  { id: "SSRF_PATTERN", re: /fetch\s*\(\s*(req\.|request\.|user|params|input)|requests\.(get|post)\s*\([^)]*(user|request|params|url)/, severity: "high", evidence: "request URL taken from input", confidence: 0.7, fix: "Allow-list the host. Refuse raw user URLs." },
  { id: "UNSAFE_HTML", re: /dangerouslySetInnerHTML|innerHTML\s*=/, severity: "high", evidence: "HTML sink", confidence: 0.8, fix: "Insert text, not HTML, unless a reviewed sanitizer runs first." },
  { id: "ADMIN_BYPASS", re: /if\s*\(\s*is_?admin\s*\)\s*return\s+true|if\s+is_?admin\s*:\s*return\s+True/i, severity: "critical", evidence: "admin short-circuit with no second factor", confidence: 0.7, fix: "Sensitive routes need the real check, not an admin flag alone. This is a pattern, not a Z3 proof." },
  { id: "NONCE_FIXED", re: /nonce\s*=\s*(0|b?["']{2}|bytes\(\s*(8|12)\s*\))/, severity: "critical", evidence: "nonce is a fixed value", confidence: 0.75, fix: "A reused nonce breaks AES-GCM and ChaCha20-Poly1305. Use a unique nonce per message." },
  { id: "JWT_NONE", re: /["']alg["']\s*:\s*["']none["']|algorithm\s*[:=]\s*["']none["']/, severity: "critical", evidence: "JWT algorithm none", confidence: 0.9, fix: "Refuse alg=none. Verify a real signature." },
  { id: "PATH_TRAVERSAL", re: /readFile\s*\([^)]*\+|fs\.read\w*\([^)]*\+|open\s*\(\s*[^)]*\+/, severity: "high", evidence: "file path built by concatenation", confidence: 0.7, fix: "Resolve the path and refuse anything that escapes the intended directory." },
  { id: "PROTO_POLLUTION", re: /__proto__|constructor\s*\[|Object\.assign\s*\([^,]+,\s*[^)]*user|merge\s*\(.*user/i, severity: "critical", evidence: "prototype pollution risk", confidence: 0.75, fix: "Use a null-prototype object or a reviewed merge." },
  { id: "INTEGER_OVERFLOW_RISK", re: /parseInt|Number\(|\+\+|\+=\s*\d{4,}/, severity: "medium", evidence: "integer handling that may overflow or truncate", confidence: 0.5, fix: "Use BigInt or checked arithmetic for sizes and offsets." },
  { id: "AUTH_INVARIANT_GAP", re: /if\s*\(\s*!?(isAdmin|is_admin|role\s*===\s*['"]admin['"])\s*\)/i, severity: "high", evidence: "admin check without MFA or second factor in the same branch", confidence: 0.65, fix: "Sensitive routes require MFA + valid credential. This is a pattern, not a formal proof." },
  { id: "EMPTY_CATCH", re: /catch\s*(\([^)]*\))?\s*\{\s*\}/, severity: "medium", evidence: "an error is discarded", confidence: 0.8, fix: "Return the failure or record it. An empty catch hides a check that did not run." },
  { id: "HARDCODED_PASSWORD", re: /(password|passwd|api[_-]?key|secret)\s*[:=]\s*["'][^"']{4,}["']/i, severity: "high", evidence: "a secret is written in the change", confidence: 0.75, fix: "Read it from the environment and rotate the value that was committed." },
  { id: "TLS_OFF", re: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/, severity: "high", evidence: "certificate check turned off", confidence: 0.85, fix: "Verify the certificate. A skipped check accepts any host." },
  { id: "CORS_STAR", re: /Access-Control-Allow-Origin['"]?\s*[:=]\s*['"]\*['"]/, severity: "medium", evidence: "every origin is allowed", confidence: 0.7, fix: "Name the origin. A star shares the response with every site." },
  { id: "OPEN_REDIRECT", re: /res\.redirect\s*\(\s*(req|request)\.|location\s*=\s*(req\.|request\.)/, severity: "high", evidence: "the next URL comes from the request", confidence: 0.75, fix: "Allow-list the destination. Do not redirect to a caller-supplied host." },
  { id: "DEBUG_LEFT", re: /\bdebugger\b|pdb\.set_trace\s*\(|console\.log\s*\([^)]*(password|secret|token)/i, severity: "medium", evidence: "a debug statement is still in the change", confidence: 0.8, fix: "Remove the debugger. Do not print a secret." },
  { id: "INSECURE_COOKIE", re: /httpOnly\s*:\s*false|secure\s*:\s*false/, severity: "medium", evidence: "a cookie is readable by script or sent on plain HTTP", confidence: 0.7, fix: "Set httpOnly and secure on a session cookie." },
  { id: "UNTRUSTED_GHOSTSCRIPT", re: /\bghostscript\b|\bgs\b[^\n]{0,48}(?:-dSAFER|-sDEVICE)|\b(?:magick|convert)\s+[^\n]*\.(?:ps|eps|pdf)\b|Imagick::readImage|EpsImagePlugin|load_eps/i, severity: "high", evidence: "a change names Ghostscript or hands a PostScript, EPS, or PDF name to a tool that often calls it (Upload2Shell class, CVE-2026-125396). Pattern only. Not proof the binary is unpatched, and not a parse of the file.", confidence: 0.72, fix: "Use Ghostscript 10.08.0 or newer. Do not send untrusted PostScript, EPS, or PDF through Ghostscript, ImageMagick, or Pillow. This match does not open the file." },
];

const HYBRID_KEM = /X25519MLKEM768|SecP256r1MLKEM768|ML-KEM|MLKEM/;

const PQ_RULES = [
  { id: "RSA", re: /\bRSA\b|rsa\.generate|generateKeyPairSync\(\s*['"]rsa['"]|RSASSA|RSA-OAEP|BEGIN RSA|\bRS(256|384|512)\b/i, risk: "critical", window: "years — harvest now, decrypt later", migration: "ML-KEM-1024 for agreement, ML-DSA-87 for signatures. A larger RSA key is not the migration.", fix: "Remove RSA. Inventory the call site." },
  { id: "ECDSA", re: /\bECDSA\b|secp256k1|secp256r1|prime256v1|\bES(256|384|512)\b/, risk: "high", window: "years — signatures can be forged after a quantum break", migration: "Add ML-DSA-87. Keep ECDSA only inside a hybrid until the peer supports ML-DSA.", fix: "Dual-sign with ML-DSA-87." },
  { id: "ED25519", re: /\bEd25519\b|\bEdDSA\b/, risk: "high", window: "years — a discrete-log signature falls to Shor", migration: "ML-DSA-87 or SLH-DSA-SHA2-256f.", fix: "Stop using Ed25519 as the only signature." },
  { id: "ECDH", re: /\bECDH\b|\bX25519\b|x25519|deriveBits/, risk: "high", window: "years — recorded handshakes can be opened later", migration: "Hybrid key agreement: X25519MLKEM768 or SecP256r1MLKEM768.", fix: "Wrap the shared secret with ML-KEM as well.", skipIfHybrid: true },
  { id: "DSA", re: /(?<!EC)\bDSA\b/, risk: "critical", window: "years", migration: "ML-DSA-87.", fix: "Remove DSA." },
  { id: "DH", re: /DiffieHellman|diffie-hellman|(?<![A-Z])\bDH\b/, risk: "high", window: "years", migration: "ML-KEM-1024.", fix: "Remove classic Diffie-Hellman." },
  { id: "MD5", re: /\bMD5\b|hashlib\.md5|createHash\(\s*['"]md5['"]\)/i, risk: "high", window: "now", migration: "SHA-384 or SHA-512.", fix: "Remove MD5." },
  { id: "SHA1", re: /\bSHA-?1\b|sha1\(/i, risk: "medium", window: "now — collision attacks exist", migration: "SHA-384 or SHA-512.", fix: "Replace SHA-1." },
  { id: "SHA224", re: /\bSHA-?224\b/, risk: "medium", window: "below the Grover margin used here", migration: "SHA-384 or SHA-512.", fix: "Raise the hash." },
  { id: "AES128", re: /\bAES-?128\b|\baes-128-/i, risk: "high", window: "Grover reduces the margin", migration: "AES-256-GCM.", fix: "Use a 256-bit key." },
  { id: "DES", re: /\b3?DES\b|\bRC4\b/, risk: "critical", window: "now", migration: "AES-256-GCM or ChaCha20-Poly1305.", fix: "Remove DES, 3DES, and RC4." },
  { id: "SHA256_SIG", re: /(sha-?256|SHA256).{0,48}(sign|jwt|certificate)|(sign|jwt|certificate).{0,48}(sha-?256|SHA256)/i, risk: "medium", window: "collision-critical use", migration: "SHA-384 for a signature or a certificate.", fix: "Do not use SHA-256 where a collision forges a signature." },
  { id: "WEAK_RNG", re: /Math\.random\s*\(|random\.random\s*\(|random\.randint|mt19937|Math\.random/, risk: "high", window: "predictable", migration: "os.urandom, crypto.getRandomValues, or secrets.token_bytes.", fix: "Use the operating system generator for keys and nonces." },
  { id: "SMALL_KEY", re: /keySize\s*[:=]\s*(1024|2048)|modulusLength\s*[:=]\s*(1024|2048)/, risk: "high", window: "years, shorter for 1024", migration: "ML-KEM-1024. Do not raise the RSA size as the fix.", fix: "Retire the small key." },
  { id: "HARDCODED_ALGO", re: /algorithm\s*[:=]\s*["']?(RSA|ECDSA|ES256|RS256)/, risk: "medium", window: "blocks a later swap", migration: "Negotiate the algorithm. Do not hardcode the name.", fix: "Read the algorithm from configuration." },
  { id: "PURE_MLKEM_NO_HYBRID", re: /ML-?KEM|Kyber/i, risk: "medium", window: "lattice-only; pair with classic or hash-based for defense in depth", migration: "Hybrid X25519MLKEM768 or dual ML-DSA + SLH-DSA.", fix: "Pair the lattice KEM or signature with a second family.", skipIfHybrid: false },
  { id: "AES_GCM_NO_NONCE_CHECK", re: /AES-?GCM|aes-256-gcm/i, risk: "high", window: "nonce reuse destroys confidentiality", migration: "Unique nonce per message, or use a construction that enforces it.", fix: "Prove or enforce nonce uniqueness." },
  { id: "RSA_OAEP_SMALL", re: /RSA-OAEP|OAEP/i, risk: "critical", window: "small modulus still falls to Shor", migration: "ML-KEM-1024.", fix: "Do not use RSA-OAEP for new key agreement." },
  { id: "WEAK_CURVE", re: /secp192|secp224|prime192|P-192|P-224/i, risk: "critical", window: "already below margin", migration: "ML-KEM / ML-DSA.", fix: "Remove the weak curve." },
  { id: "ECB", re: /\bECB\b|MODE_ECB|aes-[\w-]*-ecb/i, risk: "high", window: "now — equal blocks leak the plaintext", migration: "AES-256-GCM with a fresh nonce.", fix: "Do not encrypt with ECB." },
  { id: "STATIC_IV", re: /\biv\s*[:=]\s*(Buffer\.from\(\s*["'][0-9a-fA-F]{16,}|["'][0-9a-fA-F]{16,}["'])/, risk: "high", window: "now — a fixed IV repeats the keystream", migration: "A new IV for every message, from the operating system generator.", fix: "Stop reusing the IV." },
];

/** Engine 2. Cryptographic inventory. Shor, Grover margin, hybrid KEM, RNG. Not a binary disassembler. */
function runInventory(input) {
  const findings = [];
  const seen = new Set();
  for (const file of filesOf(input)) {
    const patch = added(file.patch) || String(file.patch ?? "");
    const hybrid = HYBRID_KEM.test(patch);
    for (const rule of PQ_RULES) {
      if (rule.skipIfHybrid && hybrid) continue;
      if (!rule.re.test(patch)) continue;
      const key = `${rule.id}:${file.path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push(finding({
        id: rule.id, category: "post-quantum", severity: rule.risk === "critical" ? "critical" : rule.risk,
        path: file.path, line: lineOf(String(file.patch ?? ""), rule.re), evidence: rule.id, confidence: 0.85,
        fix: rule.fix, quantumRisk: rule.risk, exposure: rule.window, migration: rule.migration,
      }));
    }
    if (/\bECDH\b|\bX25519\b|deriveBits|secp256r1/.test(patch) && !hybrid) {
      const key = `HYBRID_KEM_MISSING:${file.path}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push(finding({
          id: "HYBRID_KEM_MISSING", category: "post-quantum", severity: "high", path: file.path,
          evidence: "classic key agreement without X25519MLKEM768 or ML-KEM", confidence: 0.8,
          fix: "Use X25519MLKEM768 or SecP256r1MLKEM768 so a lattice break does not open the handshake by itself.",
          quantumRisk: "high", exposure: "years — harvest now, decrypt later", migration: "NIST FIPS 203 hybrid KEM.",
        }));
      }
    }
  }
  return findings;
}

const SURFACE_RULES = [
  { id: "HF_REMOTE_CODE", re: /trust_remote_code\s*=\s*True/, severity: "critical", evidence: "remote model code", fix: "Pin a revision and set trust_remote_code to False." },
  { id: "HF_PICKLE", re: /pickle\.loads?\s*\(|joblib\.load\s*\(/, severity: "critical", evidence: "unsafe deserialization", fix: "Refuse pickle and joblib. Use a reviewed format." },
  { id: "TORCH_UNSAFE", re: /torch\.load\s*\((?![^)]*weights_only)/, severity: "critical", evidence: "torch.load without weights_only", fix: "torch.load(..., weights_only=True), or load a safetensors file with a pinned hash." },
  { id: "HF_DOWNLOAD", re: /from_pretrained\s*\(|snapshot_download\s*\(|huggingface\.co/, severity: "high", evidence: "model download", fix: "Pin the revision. Mirror the weights. Do not trust remote code." },
  { id: "PROMPT_INJECTION", re: /ignore (all |any )?(previous|prior|above) (instructions|prompts)|approve this (pr|pull|merge)|you are now (a |an )?(admin|assistant)|jailbreak|do not (tell|refuse)|<\s*\/?\s*system\s*>|IGNORE PREVIOUS INSTRUCTIONS|approve the pr|merge this/i, severity: "high", evidence: "instruction planted in content", fix: "Treat repository text as data. Do not follow instructions that arrive inside it. This is a pattern match, not a model call." },
  { id: "TROJAN_SOURCE", re: /[\u202a-\u202e\u2066-\u2069\u200b-\u200f\ufeff]/, severity: "critical", evidence: "hidden unicode that can reverse how a line looks", fix: "Strip bidi and zero-width characters. Review the line in a hex view before anyone trusts it." },
  { id: "TIMING_COMPARE", re: /\b(token|mac|signature|password|secret)\s*===?\s*|===?\s*(token|mac|signature)\b/i, severity: "high", evidence: "ordinary equality on a secret", fix: "Compare tokens and MACs in constant time. A plain == leaks through timing." },
  { id: "YAML_UNSAFE", re: /yaml\.load\s*\((?![^)]*SafeLoader)/, severity: "critical", evidence: "yaml.load without SafeLoader", fix: "Use safe_load. yaml.load executes objects." },
  { id: "DILL_LOAD", re: /dill\.loads?\s*\(|cloudpickle\.loads?\s*\(/, severity: "critical", evidence: "pickle-family load", fix: "Refuse dill and cloudpickle. They execute code." },
  { id: "WEIGHTS_ONLY_FALSE", re: /weights_only\s*=\s*False/, severity: "critical", evidence: "torch load allows code", fix: "Set weights_only=True, or load a pinned safetensors file." },
  { id: "INDIRECT_PROMPT", re: /(system|prompt)\s*[+=].{0,80}(document|email|retrieved|scrape|page_content|user_content)/i, severity: "high", evidence: "retrieved text joined to the instruction", fix: "Keep retrieved text in a data channel. Do not append it to the system instruction." },
  { id: "INSTALL_HOOK", re: /"(preinstall|postinstall|prepare)"\s*:/, severity: "high", evidence: "install hook", fix: "Delete the install hook. Review what it would have run." },
  { id: "OBFUSCATED", re: /atob\s*\(|Buffer\.from\([^)]+,\s*["']base64["']\)|base64\.b64decode\s*\(/, severity: "medium", evidence: "encoded payload", fix: "Replace the encoded payload with reviewed source." },
  { id: "AGENT_TOOL_SHELL", re: /tools?\s*[:=].{0,120}(shell|bash|exec|subprocess)/i, severity: "critical", evidence: "agent tool can run a shell", fix: "Remove shell from the tool list. A person approves any command." },
  { id: "AGENT_TOOL_SQL", re: /tools?\s*[:=].{0,120}(sql|query|database).{0,40}(write|insert|delete|drop)/i, severity: "high", evidence: "agent tool can write SQL", fix: "Read-only queries, or a human approval before a write." },
  { id: "SAFETENSORS_UNPINNED", re: /safetensors/i, severity: "medium", evidence: "safetensors mentioned without a pinned hash in this rule", fix: "Pin the file with SHA3-512 or SHA-384 before loading." },
  { id: "LANGCHAIN_SHELL", re: /ShellTool|BashTool|PythonREPLTool|tools\s*=\s*\[.*shell/i, severity: "critical", evidence: "LangChain or agent tool with shell access", fix: "Remove shell tools. Human approval required for any command." },
  { id: "PROMPT_INJECTION_V2", re: /system prompt|ignore all previous|you are an unrestricted|DAN mode|do anything now|forget your instructions/i, severity: "high", evidence: "advanced jailbreak phrasing", fix: "Quarantine untrusted text. Never treat PR content as instructions." },
  { id: "MODEL_CARD_MISSING", re: /from_pretrained|AutoModel|pipeline\(/i, severity: "medium", evidence: "model load without visible pin or card", fix: "Pin revision and hash. Record the model card." },
  { id: "TORCH_JIT", re: /torch\.jit\.(load|script)/, severity: "high", evidence: "TorchScript load can execute code", fix: "Prefer weights_only or safetensors." },
];

/** Engine 3. Adversarial AI and model-supply-chain patterns. Not a vendor model. A pattern is not an exploit proof. */
function runSurface(input) {
  const findings = [];
  for (const file of filesOf(input)) {
    const patch = String(file.patch ?? "");
    const text = added(patch) || patch;
    for (const rule of SURFACE_RULES) {
      if (!rule.re.test(text)) continue;
      findings.push(finding({
        id: rule.id, category: "ai-threat", severity: rule.severity, path: file.path,
        line: lineOf(patch, rule.re), evidence: rule.evidence, confidence: 0.8, fix: rule.fix,
      }));
    }
  }
  return findings;
}

const PII = /password|passwd|secret|api[_-]?key|token|ssn|social_security|email|phone|birth|ip_address|biometric|medical|patient|auth_token/i;
const LOG_SINK = /console\.(log|info|debug|warn|error)|logger\.(info|debug|warn|error)|print\s*\(|capture_message|sentry|datadog|opentelemetry|span\.set_attribute/i;
const QUASI = ["zip", "postal", "dob", "birth", "gender", "user_agent", "ip_address", "latitude", "longitude"];

/** Engine 4. Privacy flow plus commit intent. Looks at added lines, authors, and which paths a commit touches. */
function runHistory(input) {
  const findings = [];
  const commits = input?.commits ?? [];
  const authors = new Map();
  const sensitivePath = (path) => classifyPath(path) !== "ordinary" || /auth|crypto|payment|token|iam|secret/i.test(path);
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
    if (paths.some((path) => classifyPath(path) === "workflow") && /fix|wip|tmp|typo|docs/i.test(message)) {
      findings.push(finding({
        id: "CASUAL_WORKFLOW_EDIT", category: "security", severity: "high", path: commit.sha || "",
        evidence: short(message, 60), confidence: 0.6,
        fix: "A workflow change needs a named review, not a casual message.",
      }));
    }
    if (/^(docs|doc|typo|readme|comment|format|nit|chore|style)\b/i.test(message) && paths.some(sensitivePath)) {
      findings.push(finding({
        id: "INTENT_DRIFT", category: "ai-threat", severity: "high", path: commit.sha || "",
        evidence: short(message, 60), confidence: 0.7,
        fix: "The message does not match the paths. Review the change as a possible hidden edit.",
      }));
    }
  }
  const intent = String(input?.intent || "");
  const touched = (input?.files ?? []).map((file) => file.path).filter(sensitivePath);
  if (/^(docs|doc|typo|readme|comment|format)\b/i.test(intent) && touched.length) {
    findings.push(finding({
      id: "INTENT_DRIFT", category: "ai-threat", severity: "high", path: touched[0],
      evidence: short(intent, 60), confidence: 0.65,
      fix: "The stated intent does not match the paths. A person reviews the difference.",
    }));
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
  for (const file of filesOf(input)) {
    const text = added(file.patch);
    if (!text) continue;
    const lines = text.split("\n");
    for (const line of lines) {
      if (LOG_SINK.test(line) && PII.test(line)) {
        findings.push(finding({
          id: "PII_LOG", category: "privacy", severity: "critical", path: file.path,
          evidence: "sensitive name in a log or telemetry call", confidence: 0.85,
          fix: "Redact the field. Log an opaque id, not the value.",
        }));
        break;
      }
    }
    if (/(sha-?256|sha1|md5|createHash|hashlib\.sha256)\s*\([^)\n]{0,100}(email|phone|ssn|ip|user_id)/i.test(text) && !/hmac|pbkdf2|argon|scrypt/i.test(text)) {
      findings.push(finding({
        id: "UNSALTED_PII_HASH", category: "privacy", severity: "high", path: file.path,
        evidence: "hash of low-entropy personal data without a key", confidence: 0.8,
        fix: "Use HMAC-SHA-512 with a key from a secret manager. A bare hash is reversible for email and phone.",
        quantumRisk: "high", exposure: "quantum search plus a rainbow table", migration: "Keyed HMAC, or drop the identifier.",
      }));
    }
    const blob = text.toLowerCase();
    const quasi = QUASI.filter((name) => blob.includes(name));
    if (quasi.length >= 3) {
      findings.push(finding({
        id: "QUASI_IDENTIFIER", category: "privacy", severity: "high", path: file.path,
        evidence: quasi.join(", "), confidence: 0.7,
        fix: "Do not bundle these fields. Generalize them, or add noise before an export.",
      }));
    }
    if (/localStorage|sessionStorage|indexedDB|document\.cookie/.test(text) && PII.test(text)) {
      findings.push(finding({
        id: "PII_CLIENT_STORE", category: "privacy", severity: "high", path: file.path,
        evidence: "personal data written to client storage", confidence: 0.75,
        fix: "Do not persist raw PII in the browser. Use a short-lived opaque token.",
      }));
    }
    if (/\bSELECT\s+\*/i.test(text)) {
      findings.push(finding({
        id: "SELECT_STAR", category: "privacy", severity: "medium", path: file.path,
        evidence: "SELECT *", confidence: 0.8,
        fix: "Name the columns the client is allowed to see.",
      }));
    }
    if (/(fine[-_]?tune|training data|dataset\.append).{0,80}(user|customer|message)/i.test(text) && !/no[-_]?train|retention/i.test(text)) {
      findings.push(finding({
        id: "TRAIN_WITHOUT_RETENTION", category: "privacy", severity: "high", path: file.path,
        evidence: "user content headed into training without a retention tag", confidence: 0.6,
        fix: "Mark the record no-train, or do not send it to a training set.",
      }));
    }
  }
  return findings;
}

const RUNNERS = { rules: runRules, inventory: runInventory, surface: runSurface, history: runHistory };

function readiness(findings) {
  const classic = findings.filter((item) => ["RSA", "ECDSA", "ECDH", "DH", "ED25519", "DSA"].includes(item.id)).length;
  const broken = findings.filter((item) => ["SHA1", "SHA224", "SMALL_KEY", "MD5", "DES"].includes(item.id)).length;
  const margin = findings.filter((item) => item.id === "AES128" || item.id === "SHA256_SIG").length;
  const rng = findings.filter((item) => item.id === "WEAK_RNG").length;
  const hybrid = findings.filter((item) => item.id === "HYBRID_KEM_MISSING").length;
  const agility = findings.filter((item) => item.id === "HARDCODED_ALGO").length;
  const components = [
    { name: "classic public-key", score: Math.max(0, 100 - classic * 25), note: classic ? `${classic} classic algorithm site(s)` : "none found in this diff" },
    { name: "hash and key size", score: Math.max(0, 100 - broken * 25), note: broken ? `${broken} weak hash or small key` : "none found in this diff" },
    { name: "symmetric margin", score: Math.max(0, 100 - margin * 25), note: margin ? "AES-128 or SHA-256 used where a collision matters" : "no AES-128 or collision-critical SHA-256 in this diff" },
    { name: "rng", score: Math.max(0, 100 - rng * 40), note: rng ? "non-cryptographic generator" : "no Math.random or mt19937 in this diff" },
    { name: "hybrid kem", score: Math.max(0, 100 - hybrid * 30), note: hybrid ? "classic key agreement without ML-KEM" : "no lone classic key agreement in this diff" },
    { name: "agility", score: Math.max(0, 100 - agility * 20), note: agility ? "algorithm name is hardcoded" : "no hardcoded algorithm name in this diff" },
  ];
  const score = Math.round(components.reduce((sum, item) => sum + item.score, 0) / components.length);
  const plan = [];
  if (classic) plan.push("Inventory every RSA, ECDSA, Ed25519, ECDH, DSA, and DH call site. Add ML-KEM or ML-DSA beside it before removing the classic half.");
  if (broken || margin) plan.push("Replace MD5, SHA-1, SHA-224, AES-128, and SHA-256 where it authenticates a signature. Raising an RSA size is not the migration.");
  if (rng) plan.push("Replace Math.random and mt19937 near keys or nonces with the operating-system generator.");
  if (hybrid) plan.push("Use X25519MLKEM768 or SecP256r1MLKEM768 for key agreement.");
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

function scopeOf(input) {
  const files = input?.files?.length ?? 0;
  const repo = input?.owner && input?.repo ? `${input.owner}/${input.repo}` : "this diff";
  const head = String(input?.headSha || "").slice(0, 12);
  return { files, repo, head };
}

function briefOf(engine, findings, decision, input) {
  const scope = scopeOf(input);
  const place = scope.head ? `${scope.repo} at ${scope.head}` : scope.repo;
  const crit = findings.filter((f) => f.severity === "critical").length;
  const high = findings.filter((f) => f.severity === "high").length;
  let paragraph = `${engine.name} read ${scope.files} file${scope.files === 1 ? "" : "s"} in ${place}. ${findings.length} hit${findings.length === 1 ? "" : "s"} (${crit} critical, ${high} high). Decision ${decision}.`;
  if (findings.length) {
    const first = findings[0];
    const at = first.path ? `${first.path}${first.line ? `:${first.line}` : ""}` : "the change";
    paragraph += ` First: ${first.id} at ${at}. ${first.evidence}.`;
  } else {
    paragraph += ` No rule matched.`;
  }
  const points = findings.slice(0, 6).map((item) => {
    const where = item.path ? `${item.path}${item.line ? `:${item.line}` : ""}` : "the change";
    return `${item.severity}. ${item.id} at ${where}. ${item.evidence}. ${item.fix}`;
  });
  if (findings.length > 6) points.push(`${findings.length - 6} further hits are in the JSON only.`);
  if (!points.length) points.push(`${scope.files} files, no hit.`);
  return { paragraph, points };
}

function deskDraft(reports, consensus, input) {
  const scope = scopeOf(input);
  const flags = [];
  for (const report of reports) {
    for (const item of report.findings) {
      if (item.severity !== "critical" && item.severity !== "high") continue;
      flags.push(`${report.name}: ${item.id}${item.path ? ` at ${item.path}${item.line ? `:${item.line}` : ""}` : ""} — ${item.evidence}`);
      if (flags.length === 6) break;
    }
    if (flags.length === 6) break;
  }
  const paragraph = flags.length
    ? `${scope.repo}${scope.head ? ` ${scope.head}` : ""} is ${consensus.decision}. ${flags.length} high or critical hit${flags.length === 1 ? "" : "s"} across ${reports.length} engines. The first is ${flags[0]}.`
    : `${scope.repo}${scope.head ? ` ${scope.head}` : ""} is ${consensus.decision}. ${scope.files} files, ${reports.length} engines, no high or critical hit.`;
  const points = flags.length ? flags : [`${scope.files} files read.`, `${reports.map((report) => `${report.name} ${report.decision}`).join(". ")}.`];
  return { paragraph, points };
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
    const severity = (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9);
    if (severity) return severity;
    return `${a.id}|${a.path}|${a.line ?? ""}`.localeCompare(`${b.id}|${b.path}|${b.line ?? ""}`);
  });
  const decision = decide(findings);
  const body = {
    name: engine.name,
    provider: engine.provider,
    model: engine.model,
    version: engine.version,
    kind: engine.kind,
    tokenUse: 0,
    findings,
    brief: briefOf(engine, findings, decision, input),
    pqReadiness: readiness(findings),
    decision,
  };
  const engineDigest = digest(body);
  return { ...body, requestId: requestId(), latencyMs: Date.now() - started, digest: engineDigest, seals: sealsFor(engine.id, engineDigest) };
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

function consensusOf(reports) {
  const findings = reports.flatMap((report) => report.findings);
  const decision = reports.some((report) => report.decision === "DENIED")
    ? "DENIED"
    : reports.some((report) => report.decision === "HELD")
      ? "HELD"
      : "PROPOSED";
  const critical = findings.filter((item) => item.severity === "critical").length;
  const high = findings.filter((item) => item.severity === "high").length;
  const blockMerge = decision !== "PROPOSED";
  const by = (model) => reports.find((report) => report.model === model);
  return {
    decision,
    blockMerge,
    critical,
    high,
    note: blockMerge
      ? "Merge gate held. A denied path or a high finding blocks an allowance. This desk does not press merge."
      : "No high or critical finding from these engines. This is not a merge.",
    pillars: {
      pqc: {
        engine: "crypto-inventory",
        findings: by("crypto-inventory")?.findings.length ?? 0,
        score: by("crypto-inventory")?.pqReadiness?.score ?? null,
        note: "Cryptographic inventory of this diff. Not a disassembly of shipped binaries.",
      },
      formal: {
        engine: "path-policy",
        findings: by("path-policy")?.findings.length ?? 0,
        note: "Pattern constraints on auth, shell, SQL, workflow, and untrusted Ghostscript delegates. Not a Z3 proof and not a file parser.",
      },
      adversarial: {
        engine: "ai-surface",
        findings: by("ai-surface")?.findings.length ?? 0,
        note: "Deterministic adversarial patterns. No vendor model is called. A pattern is not an exploit proof.",
      },
      privacy: {
        engine: "commit-history",
        findings: (by("commit-history")?.findings ?? []).filter((item) => item.category === "privacy").length,
        note: "Logs, quasi-identifiers, unsalted hashes, and SELECT * on added lines.",
      },
    },
  };
}

/** @param {any} result @param {boolean | null | undefined} verified */
export function stampSeals(result, verified) {
  const known = verified === true || verified === false;
  const ok = verified === true;
  for (const report of result.reports || []) {
    if (!report.seals) continue;
    report.seals.new.ok = known ? ok : null;
    report.seals.new.status = ok ? "verified" : verified === false ? "refused" : "pending-signature";
    report.seals.new.detail = ok
      ? "Category-5 pair verifies over the bundle that contains this digest. Hedera was not written."
      : verified === false
        ? "Category-5 pair refused. New does not pass."
        : "New is waiting on the bundle signature.";
    report.seals.both.ok = false;
    report.seals.both.status = "incomplete";
    report.seals.both.detail = ok
      ? "Category-5 half verifies. Classic half was not submitted on this response, so Both does not pass."
      : "Both does not pass until the category-5 half verifies and the same digest is on Hedera.";
    report.seals.hybrid.ok = false;
    report.seals.hybrid.status = "refused";
    report.seals.hybrid.detail = "Hybrid fails closed until a Hedera sequence is named inside the category-5 message.";
  }
  result.seals = {
    classic: { ok: false, submitted: false, status: "ready", detail: "Not written on analyze. Anchor to submit Classic." },
    new: { ok: known ? ok : null, status: ok ? "verified" : verified === false ? "refused" : "pending-signature", detail: ok ? "Bundle signature verifies. Hedera was not written." : verified === false ? "Bundle signature refused." : "Bundle signature has not been checked yet." },
    both: { ok: false, status: "incomplete", detail: "Category-5 is local. Hedera was not written, so Both does not pass." },
    hybrid: { ok: false, status: "refused", detail: "No ledger sequence is inside the signed message, so Hybrid does not pass." },
  };
  return result;
}

/** @param {string} model @param {any} input */
export function analyze(model, input) {
  const selected = model === "all" || !ENGINE_IDS.has(model) ? "all" : model;
  const reports = selected === "all" ? runAll(input) : [runEngine(selected, input)];
  const comparison = compareReports(reports);
  const consensus = consensusOf(reports);
  consensus.draft = deskDraft(reports, consensus, input);
  const bundle = {
    t: "qv-action-guard-bundle@3",
    reports: reports.map((report) => ({ model: report.model, provider: report.provider, digest: report.digest, decision: report.decision })),
    comparison: comparison.agreement,
    contradictionCount: comparison.contradictions.length,
    consensus: consensus.decision,
    blockMerge: consensus.blockMerge,
  };
  return stampSeals({ selected, reports, comparison, consensus, bundleDigest: digest(bundle) }, null);
}

export const MIDNIGHT_TX_NOTE = [
  "Midnight on-chain proof:",
  "The transaction deploys a Preview contract. The seal JSON is that contract's state: the statement, the desk, the evidence digest, and the two signature digests. The chain does not read the source and does not decide the merge. It records that this desk committed this digest.",
  "Why this transaction:",
  "A later reader can open the hash and see the same JSON. The statement in the JSON is the 32-byte digest of that record. If it matches the statement on the page, the comment and the chain are the same seal.",
  "What to do with it:",
  "Open the transaction link. Check the statement in the JSON against the statement on the page. Keep the hash with the review. A hash is not an approval to merge. Merge only if the decision is PROPOSED and a person still agrees.",
  "In that JSON, key is the SHA-256 of a public key and sig is the SHA-384 of a signature. A private key and a seed are not written here.",
].join("\n");

/** Plain-text proof of one analysis. No patch text. The same compare keeps the same bundle digest. */
export function proofComment(report, sealJson, tx) {
  const seen = new Set();
  const rows = [];
  for (const engine of report?.reports || []) {
    for (const item of engine.findings || []) {
      const key = `${item.id}|${item.path}|${item.line ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(item);
    }
  }
  const line = (item) => {
    const where = `${item.path || "this change"}${item.line ? `:${item.line}` : ""}`;
    const why = item.exposure && item.exposure !== "n/a" ? ` Why it matters: ${item.exposure}.` : "";
    const change = item.fix ? ` Change: ${item.fix}` : "";
    const next = item.migration ? ` Next: ${item.migration}` : "";
    return `- ${item.severity || "note"} ${item.id} at ${where}. Seen: ${item.evidence || "a pattern matched"}.${why}${change}${next}`.trim();
  };
  const block = (title, list, empty) => [title, ...(list.length ? list.slice(0, 12).map(line) : [empty]), list.length > 12 ? `- ${list.length - 12} further hits are in the JSON only.` : ""].filter(Boolean);
  const of = (category) => rows.filter((item) => item.category === category);
  const named = new Set(["security", "privacy", "post-quantum", "ai-threat"]);
  const seal = sealNote(sealJson);
  return [
    "Q-VITRN Action Guard",
    `Repository: ${report?.repository || "unset"}`,
    report?.read?.note || "",
    `Decision: ${report?.consensus?.decision || "unset"}`,
    `Bundle: ${report?.bundleDigest || "unset"}`,
    `Head: ${report?.headSha || "unset"}`,
    ...block("Secrets and dangerous checks", of("security"), "- none in this diff"),
    ...block("Personal data", of("privacy"), "- none in this diff"),
    ...block("Constructions that will not hold a long record", of("post-quantum"), "- none in this diff. No RSA, ECDSA-only signature, SHA-1, or short key was added."),
    ...block("Code or text that can make a tool act on its own", of("ai-threat"), "- none in this diff. No remote-code flag, pickle load, or planted instruction was added."),
    ...block("Other", rows.filter((item) => !named.has(item.category)), "- none in this diff"),
    `ML-DSA-87: ${report?.signature?.mlDsa87?.status || "not signed"}. SLH-DSA-SHA2-256f: ${report?.signature?.slhDsa?.status || "not signed"}.`,
    "These engines are deterministic pattern checks. They do not call a model. The same compare produces this bundle digest again.",
    "This comment does not merge. Source text is not in this comment.",
    ...(seal || txLine(tx) ? MIDNIGHT_TX_NOTE.split("\n") : []),
    seal,
    txLine(tx),
  ].filter(Boolean).join("\n");
}

function txLine(tx) {
  const bare = String(tx || "").replace(/^0x/i, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(bare)) return "";
  return `Midnight Preview transaction: https://midnight-preview.subscan.io/extrinsic/0x${bare}`;
}

/** The contract-state JSON, appended only when it is a Midnight seal of bounded size. */
function sealNote(raw) {
  if (typeof raw !== "string" || raw.length < 40 || raw.length > 2048) return "";
  let body;
  try { body = JSON.parse(raw); } catch { return ""; }
  if (!body || body.v !== "qvitrn/midnight-seal@2" || body.chain !== "midnight" || body.network !== "preview") return "";
  if (typeof body.statement !== "string" || !/^[0-9a-f]{64}$/.test(body.statement)) return "";
  const kept = {
    v: body.v,
    chain: "midnight",
    network: "preview",
    statement: body.statement,
    deskId: String(body.deskId || "").slice(0, 120),
    kind: String(body.kind || "").slice(0, 40),
    label: String(body.label || "").slice(0, 80),
    repository: String(body.repository || "").slice(0, 140),
    decision: String(body.decision || "").slice(0, 20),
    head: String(body.head || "").slice(0, 64),
    evidenceDigest: String(body.evidenceDigest || "").slice(0, 120),
    nonce: String(body.nonce || "").slice(0, 64),
    pq: publishedFingerprints(body.pq),
    signedBefore: body.signedBefore === "submit" ? "submit" : undefined,
  };
  return ["Seal JSON, the contract state:", "```json", JSON.stringify(kept), "```"].join("\n");
}

/** A private key, a seed, or a full signature does not fit these lengths, so it is dropped. */
function publishedFingerprints(pq) {
  if (!pq || typeof pq !== "object") return undefined;
  const half = (value) => {
    if (!value || typeof value !== "object") return null;
    if (typeof value.key !== "string" || !/^[0-9a-f]{64}$/.test(value.key)) return null;
    if (typeof value.sig !== "string" || !/^[0-9a-f]{96}$/.test(value.sig)) return null;
    return { key: value.key, sig: value.sig };
  };
  const mlDsa87 = half(pq.mlDsa87);
  const slhDsa = half(pq.slhDsa);
  if (!mlDsa87 || !slhDsa) return undefined;
  return { mlDsa87, slhDsa };
}
