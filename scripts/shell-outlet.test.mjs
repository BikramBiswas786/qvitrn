import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function source(path) {
  return readFileSync(join(root, path), "utf8");
}

test("the shell renders the route outlet on every chain", () => {
  const shell = source("src/components/qvitrn/shell.tsx");
  assert.doesNotMatch(shell, /MidnightProduct/);
  assert.doesNotMatch(shell, /midnightDesk/);
  assert.match(shell, /\{children\}/);
});

test("Action Guard and Recovery are not replaced by the generic Midnight screen", () => {
  const guard = source("src/routes/action-guard.index.tsx");
  const recovery = source("src/routes/recovery.tsx");
  const demos = source("src/routes/demos.tsx");
  assert.doesNotMatch(guard, /MidnightProduct/);
  assert.doesNotMatch(recovery, /MidnightProduct/);
  assert.doesNotMatch(demos, /return <MidnightProduct/);
  assert.match(guard, /ActionGuardPage/);
  assert.match(recovery, /RecoveryPage/);
  assert.match(demos, /data-page="demos"/);
});
