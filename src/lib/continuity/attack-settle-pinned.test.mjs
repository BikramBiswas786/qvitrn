import test from "node:test";
import assert from "node:assert/strict";
import { authorizeFromOwner, createClaimant, createGuardianIdentity, createOwnerPack, releaseFromIdentity, resignWithOwnKeys, settleRecovery, verifyBundle } from "./envelope.mjs";
import { unb64 } from "../trust/trust.mjs";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_128f } from "@noble/post-quantum/slh-dsa.js";

async function settled(text = "settle-pin-canary") {
  const made = [1, 2, 3].map((index) => createGuardianIdentity(index));
  const owner = await createOwnerPack(text, made.map((item) => item.publicCard));
  assert.equal(owner.ok, true, owner.detail);
  const claimant = createClaimant();
  const pk = unb64(claimant.publicCard.publicKeyB64);
  const sk = unb64(claimant.secretKeyB64);
  const auth = authorizeFromOwner(owner.ownerSigning, owner.publicPack, pk);
  const rel = [releaseFromIdentity(made[0].identity, owner.publicPack, pk, auth.auth), releaseFromIdentity(made[1].identity, owner.publicPack, pk, auth.auth)];
  const next = await settleRecovery(owner.publicPack, rel, sk, owner.padShares.slice(0, 2), owner.beaconShares.slice(0, 2), owner.witnessShares.slice(0, 2));
  assert.equal(next.ok, true, next.detail);
  return { owner, next };
}

test("settled pack: the new signer is reached from the owner's trust root through a signed handover", async () => {
  const { owner, next } = await settled();
  const env = next.publicPack.envelope;
  assert.equal(env.lineage.length, 1);
  assert.ok(env.successor, "the settled pack names its own successor");
  assert.doesNotMatch(JSON.stringify(next.publicPack), /dsaSk|slhSk|secretKey/);
  const v = verifyBundle({ envelope: env }, owner.trust);
  assert.equal(v.ok, true, v.detail);
  assert.equal(v.assurance, "pinned");
  assert.match(v.detail, /through 1 signed handover/);
  // without a trust root it still says self-consistent only
  assert.equal(verifyBundle({ envelope: env }).assurance, "self-consistent only");
});

test("settled pack: re-signing, a forged handover, or another owner's trust root is refused", async () => {
  const { owner, next } = await settled();
  const env = next.publicPack.envelope;
  // carried-key swap on the settled pack
  assert.equal(verifyBundle({ envelope: resignWithOwnKeys(env) }, owner.trust).ok, false);
  // an attacker writes a handover signed by their own keys naming their own keys, then re-signs with them
  const a = { dsa: ml_dsa65.keygen(), slh: slh_dsa_sha2_128f.keygen() };
  const forgedLineage = [{ ...env.lineage[0], signatures: { mlDsa65: env.lineage[0].signatures.mlDsa65, slhDsa: env.lineage[0].signatures.slhDsa }, next: { dsaPk: Buffer.from(a.dsa.publicKey).toString("base64"), slhPk: Buffer.from(a.slh.publicKey).toString("base64") } }];
  const resigned = resignWithOwnKeys({ ...env, lineage: forgedLineage });
  assert.equal(verifyBundle({ envelope: resigned }, owner.trust).ok, false);
  // the honest settled pack under a different owner's trust root
  const other = await settled("other-owner");
  assert.equal(verifyBundle({ envelope: env }, other.owner.trust).ok, false);
});

