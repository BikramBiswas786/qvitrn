import assert from "node:assert/strict";
import test from "node:test";
import { x25519 } from "@noble/curves/ed25519.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { generateHybridOwner } from "./hybrid-sign.mjs";
import { emptyRecovery } from "./recovery.mjs";
import { openArtifact, sealArtifact } from "./vault.mjs";
import { STANDARD, applyHybrid, assertAdapter, hybridMint, phraseRejected, publicView } from "./standard.mjs";

const CHAIN = "midnight:preview";
const CONTRACT = "671410eb82d1d8b5207972c0f8831dda380be6b61bb287d56ff93bd040d07006";
const NOW = 1_764_540_000;
const PHRASE = Array.from({ length: 32 }, (_, index) => `word${index}`).join(" ");

test("a 32-word phrase is rejected as an owner", () => {
  const owner = generateHybridOwner();
  assert.throws(() => phraseRejected(PHRASE), /not an owner key/);
  assert.throws(() => hybridMint({ chainId: CHAIN, contract: CONTRACT, tokenId: "p-1", owner, now: NOW, metadataCommitment: PHRASE }), /not an owner key/);
});

test("ML-DSA alone does not meet the hybrid standard", () => {
  const owner = generateHybridOwner();
  const minted = hybridMint({ chainId: CHAIN, contract: CONTRACT, tokenId: "h-1", owner, now: NOW, metadataCommitment: "aa" });
  assert.equal(minted.result.ok, true);
  const stripped = applyHybrid(minted.result.state, minted.intent, { mlDsa: minted.signatures.mlDsa }, minted.publicKeys, NOW, { chainId: CHAIN, contract: CONTRACT });
  assert.equal(stripped.ok, false);
  assert.equal(stripped.reason, "profile");
});

test("dual signature mints and the public view hides secrets", () => {
  const owner = generateHybridOwner();
  const minted = hybridMint({ chainId: CHAIN, contract: CONTRACT, tokenId: "h-2", owner, now: NOW, metadataCommitment: "aa" });
  assert.equal(minted.signatures.mlDsa.length, STANDARD.profiles.signature.pqSignature);
  assert.equal(minted.signatures.ed25519.length, STANDARD.profiles.signature.classicSignature);
  assert.equal(minted.result.state.status, "owned");
  assert.equal(minted.result.state.ownerKeyId, owner.pq.keyId);
  const view = publicView({ ...minted.result.state, secretKey: owner.pq.secretKey, phrase: PHRASE, plaintext: new Uint8Array([1]) });
  assert.equal(Object.hasOwn(view, "secretKey"), false);
  assert.equal(Object.hasOwn(view, "phrase"), false);
  assert.equal(Object.hasOwn(view, "plaintext"), false);
  assert.equal(view.ownerKeyId, owner.pq.keyId);
});

test("a chain adapter must not pretend to verify post-quantum signatures", () => {
  assert.equal(assertAdapter({ chainId: CHAIN, contract: CONTRACT, verifiesPqSignatures: false, ownerSource: "ml-dsa-65+ed25519" }), true);
  assert.throws(() => assertAdapter({ chainId: CHAIN, contract: CONTRACT, verifiesPqSignatures: true }), /without a verifier/);
  assert.throws(() => assertAdapter({ chainId: CHAIN, contract: CONTRACT, verifiesPqSignatures: false, ownerSource: "phrase" }), /phrase is not an owner/);
  assert.throws(() => assertAdapter({ chainId: CHAIN, contract: CONTRACT, verifiesPqSignatures: false, chainAccountIsOwner: true }), /chain account is not the token owner/);
});

test("the artifact opens only with both KEM shares", () => {
  const kem = ml_kem768.keygen();
  const classic = x25519.utils.randomSecretKey();
  const classicPublic = x25519.getPublicKey(classic);
  const pkg = sealArtifact({
    plaintext: new TextEncoder().encode("lab record"),
    tokenId: "h-3",
    chainId: CHAIN,
    contract: CONTRACT,
    recipientKemPublic: kem.publicKey,
    recipientX25519Public: classicPublic,
  });
  const keys = {
    recipientKemSecret: kem.secretKey,
    recipientX25519Secret: classic,
    recipientKemPublic: kem.publicKey,
    recipientX25519Public: classicPublic,
  };
  assert.equal(new TextDecoder().decode(openArtifact({ pkg, ...keys })), "lab record");
  const flipped = { ...pkg, chunks: pkg.chunks.map((chunk) => ({ ...chunk, body: chunk.body.slice(0, -2) + (chunk.body.endsWith("00") ? "ff" : "00") })) };
  assert.throws(() => openArtifact({ pkg: flipped, ...keys }));
});

test("recovery still requires two of three guardians", () => {
  const guardians = [generateHybridOwner(), generateHybridOwner(), generateHybridOwner()];
  const recovery = emptyRecovery({ tokenId: "h-4", ownerKeyId: "qht:key:owner", guardians });
  assert.equal(recovery.guardianKeyIds.length, 3);
  assert.throws(() => emptyRecovery({ tokenId: "h-4", ownerKeyId: "qht:key:owner", guardians: guardians.slice(0, 2) }), /three guardians/);
});
