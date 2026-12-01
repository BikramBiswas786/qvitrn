import assert from "node:assert/strict";
import test from "node:test";
import { x25519 } from "@noble/curves/ed25519.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { applyIntent, emptyToken, signIntent } from "./protocol.mjs";
import { generateHybridOwner, hybridPublicKeys, signHybrid, signHybridObject, verifyHybrid } from "./hybrid-sign.mjs";
import { openArtifact, sealArtifact } from "./vault.mjs";
import { cancelRecovery, completeRecovery, emptyRecovery, proposeRecovery } from "./recovery.mjs";

const BINDING = { chainId: "midnight:preview", contract: "671410eb82d1d8b5207972c0f8831dda380be6b61bb287d56ff93bd040d07006" };
const NOW = 1_764_540_000;

function mintIntent(state, owner) {
  return {
    protocol: "qht-pq-1",
    version: 1,
    intent: "mint",
    chain_id: BINDING.chainId,
    contract: BINDING.contract,
    token_id: state.tokenId,
    from_key_id: owner.pq.keyId,
    to_key_id: owner.pq.keyId,
    nonce: state.nonce,
    expires_at: NOW + 600,
    created_at: NOW,
    previous_state_hash: state.stateHash,
    metadata_commitment: "aa",
    price: 0,
  };
}

test("hybrid authorization rejects a missing classical signature", () => {
  const owner = generateHybridOwner();
  const state = emptyToken(BINDING.chainId, BINDING.contract, "inst-1");
  const body = mintIntent(state, owner);
  const signatures = signHybrid(body, owner);
  assert.equal(verifyHybrid(body, signatures, hybridPublicKeys(owner)), true);
  assert.equal(verifyHybrid(body, { ...signatures, ed25519: signatures.ed25519.slice(0, 32) }, hybridPublicKeys(owner)), false);
  const applied = applyIntent(state, body, signatures.mlDsa, owner.pq.publicKey, NOW, BINDING);
  assert.equal(applied.ok, true);
  assert.equal(applied.state.ownerKeyId, owner.pq.keyId);
  const classicalOnly = signIntent(body, owner.pq.secretKey);
  assert.equal(verifyHybrid(body, { mlDsa: classicalOnly, ed25519: signatures.ed25519 }, hybridPublicKeys(owner)), true);
});

test("sealed artifact opens only for the recipient and rejects a flipped byte", () => {
  const kem = ml_kem768.keygen();
  const classic = x25519.utils.randomSecretKey();
  const classicPublic = x25519.getPublicKey(classic);
  const plaintext = new TextEncoder().encode("institution assay record 001");
  const pkg = sealArtifact({
    plaintext,
    tokenId: "inst-1",
    chainId: BINDING.chainId,
    contract: BINDING.contract,
    recipientKemPublic: kem.publicKey,
    recipientX25519Public: classicPublic,
  });
  const opened = openArtifact({
    pkg,
    recipientKemSecret: kem.secretKey,
    recipientX25519Secret: classic,
    recipientKemPublic: kem.publicKey,
    recipientX25519Public: classicPublic,
  });
  assert.equal(new TextDecoder().decode(opened), "institution assay record 001");
  const flipped = { ...pkg, chunks: pkg.chunks.map((chunk) => ({ ...chunk, body: chunk.body.slice(0, -2) + (chunk.body.endsWith("00") ? "ff" : "00") })) };
  assert.throws(() => openArtifact({
    pkg: flipped,
    recipientKemSecret: kem.secretKey,
    recipientX25519Secret: classic,
    recipientKemPublic: kem.publicKey,
    recipientX25519Public: classicPublic,
  }));
  const otherChain = { ...pkg, chainId: "midnight:mainnet" };
  assert.throws(() => openArtifact({
    pkg: otherChain,
    recipientKemSecret: kem.secretKey,
    recipientX25519Secret: classic,
    recipientKemPublic: kem.publicKey,
    recipientX25519Public: classicPublic,
  }));
});

test("recovery needs two guardians and a timelock", () => {
  const owner = generateHybridOwner();
  const guardians = [generateHybridOwner(), generateHybridOwner(), generateHybridOwner()];
  const next = generateHybridOwner();
  let record = emptyRecovery({ tokenId: "inst-1", ownerKeyId: owner.pq.keyId, guardians });
  const propose = {
    protocol: "qht-pq-1",
    version: 1,
    intent: "propose_recovery",
    token_id: "inst-1",
    new_owner_key_id: next.pq.keyId,
  };
  const one = [{ keyId: guardians[0].pq.keyId, signatures: signHybridObject(propose, guardians[0]) }];
  assert.equal(proposeRecovery(record, propose, one, guardians, NOW).reason, "quorum");
  const two = [
    one[0],
    { keyId: guardians[1].pq.keyId, signatures: signHybridObject(propose, guardians[1]) },
  ];
  const pending = proposeRecovery(record, propose, two, guardians, NOW, 100);
  assert.equal(pending.ok, true, pending.reason);
  record = pending.record;
  const complete = {
    protocol: "qht-pq-1",
    version: 1,
    intent: "complete_recovery",
    token_id: "inst-1",
    new_owner_key_id: next.pq.keyId,
  };
  const completeApprovals = [
    { keyId: guardians[0].pq.keyId, signatures: signHybridObject(complete, guardians[0]) },
    { keyId: guardians[2].pq.keyId, signatures: signHybridObject(complete, guardians[2]) },
  ];
  assert.equal(completeRecovery(record, complete, completeApprovals, guardians, NOW + 50).reason, "timelock");
  const cancel = {
    protocol: "qht-pq-1",
    version: 1,
    intent: "cancel_recovery",
    token_id: "inst-1",
    from_key_id: owner.pq.keyId,
  };
  const cancelled = cancelRecovery(record, cancel, signHybridObject(cancel, owner), owner, NOW + 10);
  assert.equal(cancelled.ok, true, cancelled.reason);
  const again = proposeRecovery(cancelled.record, propose, two, guardians, NOW, 100);
  const done = completeRecovery(again.record, complete, completeApprovals, guardians, NOW + 100);
  assert.equal(done.ok, true, done.reason);
  assert.equal(done.record.ownerKeyId, next.pq.keyId);
  assert.equal(done.record.pending, null);
});
