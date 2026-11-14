import test from "node:test";
import assert from "node:assert/strict";
import { FIXTURES, runFourModels } from "./four-models.mjs";
import { verifyCat5 } from "../models/models.mjs";

test("four models: new verifies, classic has no invented transaction, held stays personal", () => {
  const pack = runFourModels();
  assert.equal(pack.runs.length, 3);
  assert.deepEqual(
    pack.runs.map((run) => run.subject.decision),
    ["MOCK_STAGED", "HELD", "DENIED"],
  );
  for (const run of pack.runs) {
    assert.equal(run.models.classic.submitted, false);
    assert.equal(run.models.classic.transactionId, null);
    assert.equal(run.models.classic.hashscan, null);
    assert.equal(run.models.new.ok, true);
    assert.equal(verifyCat5(run.models.new.cat5, pack.trust, run.subject).ok, true);
    assert.equal(run.models.both.ok, false);
    assert.equal(run.models.hybrid.ok, false);
  }
  const held = pack.runs.find((run) => run.subject.path === ".github/workflows/ci.yml");
  assert.equal(held?.subject.human, "this desk only");
  const denied = pack.runs.find((run) => run.subject.path === "secrets/deploy.pem");
  assert.equal(denied?.subject.human, "cannot be approved");
  assert.equal(FIXTURES[0].path, "src/receipt.ts");
});
