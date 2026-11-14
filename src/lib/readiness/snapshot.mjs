import { dispatch, packageForAction, seedDesk, verifyPackage } from "../actionguard/core.mjs";
import { frostEnginesAgree } from "../actionguard/frost.mjs";
import { REHEARSAL_LABEL, REHEARSAL_TENANT, rehearse, rehearseFileExchange, rehearseProfiles, rehearseSeparated } from "../continuity/envelope.mjs";

/**
 * @typedef {import("../actionguard/core.d.mts").GuardAction} GuardAction
 * @typedef {import("../actionguard/core.d.mts").Command} Command
 * @typedef {{ id: string, result: string, evidence?: string }} Gate
 */

/**
 * @param {string} id
 * @param {boolean} ok
 * @param {unknown} actual
 */
function step(id, ok, actual) {
  return { id, expected: ok ? "pass" : "fail", actual, ok, network: false };
}

function actionGuardDrill() {
  const start = seedDesk();
  // The seed desk always has these three actions; a missing one fails the drill with a TypeError, as before.
  const secret = /** @type {GuardAction} */ (start.actions.find((item) => item.paths[0].includes("secrets/")));
  const held = /** @type {GuardAction} */ (start.actions.find((item) => item.paths[0].includes(".github/workflows/")));
  const safe = /** @type {GuardAction} */ (start.actions.find((item) => item.paths[0] === "src/receipt.ts"));
  const denied = dispatch(start, { type: "approve", actionId: secret.id, approverId: "mina-maintainer" });
  const self = dispatch(start, { type: "approve", actionId: safe.id, approverId: "agent-ink" });
  const approved = dispatch(start, { type: "approve", actionId: safe.id, approverId: "ada-platform" });
  const checked = dispatch(approved.desk, { type: "check", actionId: safe.id });
  const bareStage = dispatch(checked.desk, { type: "stage", actionId: safe.id });
  let desk = start;
  let frostOnly = null;
  /** @type {Command[]} */
  const walk = [
    { type: "approve", actionId: safe.id, approverId: "ada-platform" },
    { type: "check", actionId: safe.id },
    { type: "quorum", actionId: safe.id },
    { type: "stage", actionId: safe.id },
  ];
  let walkOk = true;
  for (const command of walk) {
    if (command.type === "stage" && !frostOnly) {
      frostOnly = structuredClone(desk);
      const target = frostOnly.actions.find((item) => item.id === safe.id);
      if (target) target.pq = null;
    }
    const out = dispatch(desk, command);
    desk = out.desk;
    if (out.result.ok === false) walkOk = false;
  }
  const frostAlone = frostOnly ? dispatch(frostOnly, { type: "stage", actionId: safe.id }) : { result: { ok: true, detail: "missing" }, desk };
  const staged = /** @type {GuardAction} */ (desk.actions.find((item) => item.id === safe.id));
  const pack = /** @type {Record<string, any>} */ (packageForAction(desk, safe.id));
  const verified = verifyPackage(pack, desk.trust);
  const dumped = JSON.stringify(pack);
  const frostAgrees = frostEnginesAgree();
  const steps = [
    step("secret-stays-denied", secret.state === "DENIED" && denied.result.ok === false && /** @type {GuardAction} */ (denied.desk.actions.find((item) => item.id === secret.id)).state === "DENIED", secret.state),
    step("frost-engine", frostAgrees, frostAgrees ? "agree" : "disagree"),
    step("workflow-stays-held", held.state === "HELD", held.state),
    step("agent-self-approval", self.result.ok === false, self.result.detail ?? "refused"),
    step("stage-without-quorum", bareStage.result.ok === false && /** @type {GuardAction} */ (bareStage.desk.actions.find((item) => item.id === safe.id)).state !== "MOCK_STAGED", bareStage.result.detail ?? "staged"),
    step("frost-alone-refused", frostAlone.result.ok === false, frostAlone.result.detail ?? "staged"),
    step("safe-walk-mock-staged", walkOk && staged.state === "MOCK_STAGED", staged.state),
    step("frost-and-category5", verified.checks.frost_quorum === true && verified.checks.pq_dual === true, verified.checks.frost_quorum && verified.checks.pq_dual ? "both" : "missing"),
    step("demo-tag-not-authenticity", verified.checks.demo_consistency_tag === true && pack.signature.algorithm === "demo_consistency_tag", pack.signature.algorithm),
    step("no-merged-claim", !dumped.includes("MERGED") && String(pack.providerRef).startsWith("mock-"), pack.providerRef),
  ];
  return {
    steps,
    gates: [{ id: "action-guard", result: steps.every((item) => item.ok) ? "PASS" : "FAIL", evidence: "seed desk: secret denied, workflow held, safe path MOCK_STAGED, no live provider" }],
  };
}

/** @param {Gate[]} gates */
function prefer(gates) {
  /** @type {Record<string, number>} */
  const rank = { FAIL: 3, PASS: 2, UNKNOWN: 1 };
  /** @type {Map<string, Gate>} */
  const map = new Map();
  for (const gate of gates) {
    const prior = map.get(gate.id);
    if (!prior || rank[gate.result] > rank[prior.result]) map.set(gate.id, gate);
  }
  return [...map.values()];
}

export async function snapshot() {
  const continuity = await rehearse("synthetic-canary-qvitrn");
  const profiles = await rehearseProfiles("profile-canary");
  const separated = await rehearseSeparated("synthetic-separated-canary");
  const handoff = await rehearseFileExchange("file-exchange-canary");
  const guard = actionGuardDrill();
  const steps = [...continuity.steps, ...profiles.steps, ...separated.steps, ...handoff.steps, ...guard.steps];
  const labelOk = continuity.bundle?.label === REHEARSAL_LABEL && separated.paidPilot === false;
  const gates = prefer([
    ...continuity.gates,
    ...profiles.gates,
    ...separated.gates,
    ...handoff.gates,
    ...guard.gates,
    {
      id: "pilot-rehearsal-label",
      result: labelOk ? "PASS" : "FAIL",
      evidence: `${REHEARSAL_LABEL} Tenant ${REHEARSAL_TENANT} is a local rehearsal id. paidPilot is false.`,
    },
    {
      id: "release-readiness",
      result: "UNKNOWN",
      evidence: "docs exist in this demo, but there is no named operator, no signed scope, and no independent review",
    },
    {
      id: "audit",
      result: "UNKNOWN",
      evidence: "NOT AUDITED. A self-check is not an audit.",
    },
  ]);
  return {
    type: "qv-readiness-report@1",
    label: REHEARSAL_LABEL,
    tenant: REHEARSAL_TENANT,
    paidPilot: false,
    synthetic: true,
    liveProvider: false,
    network: false,
    oneProcess: true,
    provenIndependentDevices: false,
    audit: "NOT AUDITED",
    customerData: "NOT READY FOR REAL CUSTOMER DATA",
    walkthrough: steps.every((item) => item.ok) ? "SYNTHETIC CHECKS PASSED IN THIS RUN" : "SYNTHETIC CHECKS FAILED",
    generatedAt: new Date().toISOString(),
    runner: typeof process !== "undefined" && process.release?.name === "node" ? `node ${process.version}` : "browser",
    command: "node --test src/lib/continuity/envelope.test.mjs src/lib/actionguard/desk.test.mjs src/lib/readiness/snapshot.test.mjs",
    steps,
    gates,
    passed: steps.filter((item) => item.ok).length,
    failed: steps.filter((item) => !item.ok).length,
    bundle: continuity.bundle,
    bundleTrustRoot: continuity.session?.trust ? { type: "qv-envelope-trust@1", root: continuity.session.trust.root, ownerFingerprint: continuity.session.trust.ownerFingerprint, note: "Public. Check the owner fingerprint against one you got from the owner by another path; a fingerprint read from this file proves nothing." } : null,
    ceremony: separated.ceremony,
  };
}
