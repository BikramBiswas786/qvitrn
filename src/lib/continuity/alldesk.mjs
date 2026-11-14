// @ts-nocheck
/**
 * One run of the local technical desk: fountain, two-level capsule, mailbox, calendar, alias book, and verifier-bound login.
 * Not an audit. Not a public MX. Not UR. Not three witnessed devices.
 */
import { rehearseCapsule } from "./capsule.mjs";
import { stressFountain } from "./fountain.mjs";
import { rehearseIdentity } from "./identity.mjs";
import { rehearsePost } from "./post.mjs";

export async function rehearseAll() {
  const started = Date.now();
  const fountain = stressFountain(12);
  const capsule = await rehearseCapsule();
  const post = await rehearsePost();
  const identity = await rehearseIdentity();
  const steps = [
    { id: "fountain", ok: fountain.ok === true, detail: fountain.detail || "fountain failed" },
    { id: "capsule", ok: capsule.ok === true, detail: capsule.status || "capsule failed" },
    { id: "post", ok: post.ok === true, detail: post.status || "post failed" },
    { id: "identity", ok: identity.ok === true, detail: identity.status || "identity failed" },
  ];
  const ok = steps.every((step) => step.ok);
  const ms = Date.now() - started;
  return {
    ok,
    steps,
    ms,
    status: ok
      ? `Fountain, capsule, mailbox, calendar, alias book, and login passed in ${ms} ms. A saved pad and beacon do not open without the witness. Not UR. Not a public MX. Not an audit.`
      : `Desk failed. ${steps.filter((step) => !step.ok).map((step) => step.id).join(", ")}`,
  };
}
