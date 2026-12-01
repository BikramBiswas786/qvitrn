import assert from "node:assert/strict";
import test from "node:test";
import { generateHybridOwner, signHybrid, verifyHybrid, hybridPublicKeys } from "./hybrid-sign.mjs";
import { emptyToken, applyIntent } from "./protocol.mjs";
import { previewWitness } from "./preview.mjs";
import { QHT } from "../midnight/qht.mjs";

test("a hybrid owner becomes the Preview witness without a phrase", () => {
  const owner = generateHybridOwner();
  const bound = previewWitness(owner.pq.publicKey);
  assert.equal(bound.witness.length, 32);
  assert.equal(bound.contract, QHT.contractAddress);
  const again = previewWitness(owner.pq.publicKey);
  assert.equal(bound.witnessHex, again.witnessHex);
  const other = generateHybridOwner();
  assert.notEqual(bound.witnessHex, previewWitness(other.pq.publicKey).witnessHex);
  assert.notEqual(bound.witnessHex, previewWitness(owner.pq.publicKey, "lab:witness:v1:").witnessHex);
});

test("the same owner can mint under the Preview binding", () => {
  const owner = generateHybridOwner();
  const binding = { chainId: "midnight:preview", contract: QHT.contractAddress };
  const state = emptyToken(binding.chainId, binding.contract, "desk-1");
  const now = 1_764_540_000;
  const intent = {
    protocol: "qht-pq-1",
    version: 1,
    intent: "mint",
    chain_id: binding.chainId,
    contract: binding.contract,
    token_id: state.tokenId,
    from_key_id: owner.pq.keyId,
    to_key_id: owner.pq.keyId,
    nonce: 0,
    expires_at: now + 600,
    created_at: now,
    previous_state_hash: state.stateHash,
    metadata_commitment: previewWitness(owner.pq.publicKey).witnessHex,
    price: 0,
  };
  const signatures = signHybrid(intent, owner);
  assert.equal(verifyHybrid(intent, signatures, hybridPublicKeys(owner)), true);
  const minted = applyIntent(state, intent, signatures.mlDsa, owner.pq.publicKey, now, binding);
  assert.equal(minted.ok, true);
  assert.equal(minted.state.ownerKeyId, owner.pq.keyId);
});
