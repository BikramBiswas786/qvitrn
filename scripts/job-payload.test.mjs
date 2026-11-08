import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";

const AI_JOB_SCHEMA = "q-vitrn/ai-job@1";

function sha384Text(value) {
  return createHash("sha384").update(value, "utf8").digest("hex");
}

function canonicalAiJobJson(fields) {
  return JSON.stringify({
    v: AI_JOB_SCHEMA,
    promptSha384: fields.promptSha384,
    modelSha384: fields.modelSha384,
    outputSha384: fields.outputSha384,
  });
}

describe("job-payload canonical form", () => {
  it("stable under q-vitrn/ai-job@1", () => {
    const fields = {
      promptSha384: sha384Text("p"),
      modelSha384: sha384Text("m"),
      outputSha384: sha384Text("o"),
    };
    const json = canonicalAiJobJson(fields);
    assert.equal(JSON.parse(json).v, AI_JOB_SCHEMA);
    assert.equal(sha384Text(json).length, 96);
  });
});
