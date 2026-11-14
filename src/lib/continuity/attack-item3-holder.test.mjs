// @ts-nocheck
// Regression for audit item "issuerSecret in holder credential": the credential carries no secret key,
// the holder key is made by the holder, and a holder cannot mint a token for a claim the issuer never signed.
import assert from "node:assert/strict";
import test from "node:test";
import { acceptPresentation, createHolder, createVerifier, issueChallenge, issueCredential, present } from "./identity.mjs";

test("credential has no issuer or holder secret, and a re-minted claim is refused", () => {
  const holder = createHolder();
  const issued = issueCredential({ desk: "recovery-desk", handle: "h-kappa" }, holder.publicKey);
  assert.equal(issued.ok, true, issued.detail);
  const text = JSON.stringify(issued.credential);
  assert.equal("issuerSecret" in issued.credential, false);
  assert.equal("holderSecret" in issued.credential, false);
  assert.equal(text.includes(holder.secretKey), false);
  assert.equal(issueCredential({ desk: "x-desk", handle: "y" }).ok, false, "issuer must refuse without a holder public key");

  const made = createVerifier("verifier-item3");
  const now = 1_700_000_000_000;
  // Holder edits a claim value: the issuer-signed digest list does not contain it.
  const challenged = issueChallenge(made.verifier);
  const edited = structuredClone(issued.credential);
  edited.claims.desk = "admin-desk";
  const shown = present({ credential: edited, holderSecret: holder.secretKey }, ["desk"], challenged.challenge, made.verifier.id, now, challenged.ticketPk, issued.trust);
  const verdict = shown.ok ? acceptPresentation(challenged.verifier, shown.presentation, now + 1000, challenged.head, issued.trust) : shown;
  assert.equal(verdict.ok, false);

  // A different holder key cannot present someone else's credential.
  const thief = createHolder();
  const again = issueChallenge(made.verifier);
  const stolen = present({ credential: issued.credential, holderSecret: thief.secretKey }, ["desk"], again.challenge, made.verifier.id, now, again.ticketPk, issued.trust);
  const refused = stolen.ok ? acceptPresentation(again.verifier, stolen.presentation, now + 1000, again.head, issued.trust) : stolen;
  assert.equal(refused.ok, false);

  // The honest path still works.
  const third = issueChallenge(made.verifier);
  const good = present({ credential: issued.credential, holderSecret: holder.secretKey }, ["desk"], third.challenge, made.verifier.id, now, third.ticketPk, issued.trust);
  const accepted = acceptPresentation(third.verifier, good.presentation, now + 1000, third.head, issued.trust);
  assert.equal(accepted.ok, true, accepted.detail);
  assert.equal(accepted.claims.desk, "recovery-desk");
});
