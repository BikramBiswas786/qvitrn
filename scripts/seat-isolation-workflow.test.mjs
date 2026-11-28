// The seat-isolation workflow must never paste pull request text into its shell script.
// GitHub substitutes ${{ ... }} before bash runs, so a body containing quotes, $(...) or
// backticks could break out of the string and run code on the runner.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, existsSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const yml = readFileSync(new URL("../.github/workflows/seat-isolation.yml", import.meta.url), "utf8");

/** The `run: |` block of the seat step, de-indented. */
function runBlock() {
  const lines = yml.split("\n");
  const start = lines.findIndex((line) => /^\s+run: \|\s*$/.test(line));
  assert.ok(start >= 0, "the workflow has a run block");
  const out = [];
  let indent = -1;
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === "") { out.push(""); continue; }
    const width = line.length - line.trimStart().length;
    if (indent < 0) indent = width;
    if (width < indent) break;
    out.push(line.slice(indent));
  }
  return out.join("\n");
}

/** What GitHub does: replace expressions in the script text before bash sees it. */
function substitute(text, values) {
  return text.replace(/\$\{\{\s*([^}]+?)\s*\}\}/g, (_, expr) => values[expr] ?? "");
}

function runStep(body) {
  const dir = mkdtempSync(join(tmpdir(), "seat-iso-"));
  const marker = join(dir, "pwned");
  const bin = join(dir, "bin");
  spawnSync("mkdir", [bin]);
  // Stub git so the diff names a Hedera path and the body check is reached.
  writeFileSync(join(bin, "git"), "#!/bin/sh\necho src/seats/hedera/topic.ts\n");
  chmodSync(join(bin, "git"), 0o755);
  const evil = body.replaceAll("MARKER", marker);
  const values = { "github.event.pull_request.body": evil, "github.base_ref": "main" };
  const script = join(dir, "step.sh");
  writeFileSync(script, substitute(runBlock(), values).replaceAll("/tmp/changed.txt", join(dir, "changed.txt")));
  const result = spawnSync("bash", ["-e", script], {
    env: { PATH: `${bin}:${process.env.PATH}`, BODY: evil, BASE_REF: "main" },
    encoding: "utf8",
  });
  return { status: result.status, pwned: existsSync(marker), out: result.stdout + result.stderr };
}

const EVIL = 'Fix "quotes" (parens) $(touch MARKER) `touch MARKER` "; touch MARKER; echo "';

test("the run script never interpolates event text", () => {
  assert.doesNotMatch(runBlock(), /\$\{\{/, "use env: variables instead of ${{ }} inside run");
});

test("the workflow token is read-only", () => {
  assert.match(yml, /^permissions:\s*\n\s+contents: read\s*$/m);
});

test("a hostile body fails the check without running anything", () => {
  const r = runStep(EVIL);
  assert.equal(r.pwned, false, `body text was executed:\n${r.out}`);
  assert.equal(r.status, 1, `expected a clean refusal:\n${r.out}`);
  assert.match(r.out, /Add seat-change-approved/);
});

test("seat-change-approved is still detected in a hostile body", () => {
  const r = runStep(`${EVIL}\nseat-change-approved`);
  assert.equal(r.pwned, false, `body text was executed:\n${r.out}`);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Approved in the pull request body/);
});
