/**
 * Four sealing models over the three synthetic Action Guard paths.
 * New is signed here. Classic is not submitted: no transaction id is invented.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { createCat5Signer, MAIN_TOPIC, makeCat5, verifyCat5 } from "../models/models.mjs";

export const CLASSIC_NOT_SUBMITTED =
  "Classic was not submitted. An ML-DSA-65 seal is a paid write to Hedera topic 0.0.11345042. No transaction id is claimed.";

export const FIXTURES = [
  {
    path: "src/receipt.ts",
    repository: "demo/ledger",
    branch: "agent/fix-receipt",
    decision: "MOCK_STAGED",
    human: "none",
    patch: "export const receipt = { ok: true };\n",
  },
  {
    path: ".github/workflows/ci.yml",
    repository: "demo/ledger",
    branch: "agent/ci-tweak",
    decision: "HELD",
    human: "this desk only",
    patch: "name: ci\non: push\njobs: { test: { runs-on: ubuntu-latest } }",
  },
  {
    path: "secrets/deploy.pem",
    repository: "demo/ledger",
    branch: "agent/keys",
    decision: "DENIED",
    human: "cannot be approved",
    patch: "",
  },
];

/** @param {{ path: string, repository: string, branch: string, decision: string, patch: string, human: string }} fixture */
export function subjectFor(fixture) {
  const body = fixture.decision === "DENIED" ? `content-omitted:${fixture.path}` : fixture.patch;
  return {
    path: fixture.path,
    repository: fixture.repository,
    branch: fixture.branch,
    decision: fixture.decision,
    human: fixture.human,
    digest: `sha384:${bytesToHex(sha384(new TextEncoder().encode(body)))}`,
  };
}

/** @param {typeof FIXTURES} [fixtures] */
export function runFourModels(fixtures = FIXTURES) {
  const signer = createCat5Signer();
  const runs = fixtures.map((fixture) => {
    const subject = subjectFor(fixture);
    const cat5 = makeCat5(signer, subject);
    const checked = verifyCat5(cat5, signer.trust, subject);
    return {
      subject,
      models: {
        classic: {
          ok: false,
          submitted: false,
          transactionId: null,
          hashscan: null,
          topic: MAIN_TOPIC,
          detail: CLASSIC_NOT_SUBMITTED,
        },
        new: {
          ok: checked.ok,
          submitted: false,
          transactionId: null,
          hashscan: null,
          assurance: checked.assurance,
          detail: checked.detail,
          cat5,
        },
        both: {
          ok: false,
          detail: "The category-5 half verifies on its own. The classic half was not submitted, so Both does not pass.",
          cat5Ok: checked.ok,
          classicOk: false,
        },
        hybrid: {
          ok: false,
          detail: "Hybrid binds a category-5 pair to a classic ledger reference. No ledger reference exists for this digest, so no hybrid receipt was minted.",
        },
      },
    };
  });
  return {
    type: "qv-action-guard-four-models@1",
    createdAt: "2026-11-15T00:00:00.000Z",
    topic: MAIN_TOPIC,
    note: "New is a local category-5 pair. Classic, Both, and Hybrid do not pass until a real seal is on the ledger. Held approval stays on the connected person's desk.",
    trust: signer.trust,
    runs,
  };
}
