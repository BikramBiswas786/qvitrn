import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

function run(args: string[], cwd: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["scripts/qvitrn-desk.mjs", ...args], { cwd });
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += chunk;
    });
    child.stderr.on("data", (chunk) => {
      out += chunk;
    });
    child.on("exit", (code) => resolve({ code: code ?? 1, out }));
  });
}

test("the desktop sender refuses before any proof when the store does not arm", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qvitrn-desk-"));
  const pass = join(dir, "pass.txt");
  await writeFile(pass, "short\n");
  try {
    const refused = await run(
      ["--account", "account-user", "--passphrase-file", pass, "--dir", dir],
      "/tmp/qvitrn",
    );
    assert.equal(refused.code, 2);
    assert.equal(refused.out.includes("\"ok\":false"), true);
    const names = await readdir(dir);
    assert.deepEqual(names, ["pass.txt"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
