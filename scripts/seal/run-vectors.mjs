/**
 * Run tools/verify.mjs on every seal@1 test vector and compare with the expected result.
 *   node scripts/seal/run-vectors.mjs [--guard] [--out file.json]
 * --guard preloads net-guard.mjs so any host other than the mirror is refused and logged.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sha384 } from "@noble/hashes/sha2.js";

const root = new URL("../../", import.meta.url).pathname;
const dir = join(root, "docs/qvitrn/seal-vectors");
const files = join(dir, "files");
const V = JSON.parse(readFileSync(join(dir, "vectors.json"), "utf8"));
const guard = process.argv.includes("--guard");
const outArg = process.argv.find((a) => a.startsWith("--out="))?.slice(6);
const tmp = mkdtempSync(join(tmpdir(), "seal-vec-"));
const netLog = join(tmp, "net.log");

function stream(label, n) {
  const out = new Uint8Array(n);
  let o = 0;
  for (let i = 0; o < n; i++) {
    const b = sha384(new TextEncoder().encode(`q-vitrn/seal-vectors/${label}/${i}`));
    out.set(b.subarray(0, Math.min(48, n - o)), o);
    o += 48;
  }
  return out;
}
function pathOf(name) {
  if (existsSync(join(files, name))) return join(files, name);
  const p = join(tmp, name);
  if (name === "big-3995383.bin") writeFileSync(p, stream("big", 3_995_383));
  const t = /^thousand-(\d{4})\.txt$/.exec(name);
  if (t) writeFileSync(p, `q-vitrn seal@1 thousand-file vector ${Number(t[1])}\n`);
  return p;
}

const cases = Object.entries(V.vectors).map(([id, v]) => ({ id, seq: v.seq, expect: v.expect, files: v.files, title: v.title }));
cases.push({ id: "legacy-578", seq: 578, expect: "LEGACY", files: [], title: "Pre-spec anchor@1 stamp (sequence 578)" });
const rows = [];
for (const c of cases) {
  const args = [...(guard ? ["--import", join(root, "scripts/seal/net-guard.mjs")] : []), join(root, "tools/verify.mjs"), "--seq", String(c.seq), "--json", ...c.files.flatMap((f) => ["--file", pathOf(f)])];
  let out = "";
  let code = 0;
  try {
    out = execFileSync(process.execPath, args, { encoding: "utf8", env: { ...process.env, NET_GUARD_LOG: netLog } });
  } catch (err) {
    out = err.stdout ?? "";
    code = err.status ?? 2;
  }
  let r = {};
  try {
    r = JSON.parse(out);
  } catch {
    r = { code: "UNPARSED", detail: out.slice(0, 200) };
  }
  const pass = r.code === c.expect && (c.expect === "PASS" ? code === 0 : c.expect === "LEGACY" ? code === 3 : code === 1);
  rows.push({ id: c.id, seq: c.seq, expect: c.expect, got: r.code, exit: code, pass, detail: r.detail ?? (r.files ? `${r.files.length} file(s) covered` : ""), title: c.title });
  console.log(`${pass ? "ok  " : "BAD "} ${c.id.padEnd(10)} #${c.seq} expect ${c.expect.padEnd(18)} got ${String(r.code).padEnd(18)} exit ${code}  ${(r.detail ?? "").slice(0, 140)}`);
}
const lines = existsSync(netLog) ? readFileSync(netLog, "utf8").trim().split("\n").filter(Boolean) : [];
const tally = {};
for (const l of lines) {
  const [what, kind, target] = l.split(" ");
  const host = kind === "fetch" || what === "fetch" ? new URL(what === "fetch" ? kind : target).hostname : target;
  const key = `${what === "fetch" ? "fetch" : `${what} ${kind}`} ${host}`;
  tally[key] = (tally[key] ?? 0) + 1;
}
const hosts = Object.entries(tally).map(([k, n]) => `${k} x${n}`);
if (guard) console.log("network log: " + (hosts.join("; ") || "(none)"));
const summary = { at: new Date().toISOString(), guard, all: rows.every((r) => r.pass), rows, network: hosts };
if (outArg) writeFileSync(outArg, JSON.stringify(summary, null, 2) + "\n");
process.exit(summary.all ? 0 : 1);
