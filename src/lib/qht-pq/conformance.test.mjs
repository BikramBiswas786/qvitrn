import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hexToBytes } from "@noble/hashes/utils.js";
import test from "node:test";
import { canonicalJson } from "./canonical.mjs";
import { canonicalJsonAlt } from "./canonical-alt.mjs";
import {
  applyIntent,
  bytesToHexString,
  emptyToken,
  generateEncryptionKey,
  generateSigningKey,
  intentMessage,
  openEncapsulation,
  publicOwnerRecord,
  signIntent,
  verifySignature,
  wrapSigningSecret,
} from "./protocol.mjs";
import { messageAlt, verifyAlt } from "./verify-alt.mjs";

const BINDING = { chainId: "midnight:preview", contract: "671410eb82d1d8b5207972c0f8831dda380be6b61bb287d56ff93bd040d07006" };
const NOW = 1_764_540_000;

function intent(state, owner, fields) {
  return {
    protocol: "qht-pq-1",
    version: 1,
    intent: fields.intent,
    chain_id: BINDING.chainId,
    contract: BINDING.contract,
    token_id: state.tokenId,
    from_key_id: owner.keyId,
    to_key_id: fields.to_key_id || owner.keyId,
    nonce: state.nonce,
    expires_at: NOW + 3600,
    created_at: NOW,
    previous_state_hash: state.stateHash,
    metadata_commitment: fields.metadata_commitment || "ab",
    price: fields.price ?? 0,
  };
}

test("canonical form is stable across two encoders", () => {
  const value = { b: 1, a: "x", nested: { z: false, m: null }, list: ["b", "a"] };
  assert.equal(canonicalJson(value), canonicalJsonAlt(value));
  assert.equal(canonicalJson(value), '{"a":"x","b":1,"list":["b","a"],"nested":{"m":null,"z":false}}');
  assert.throws(() => canonicalJson(1.5), /integers/);
});

test("ML-DSA-65 intent verifies on both builders and rejects tampering", () => {
  const owner = generateSigningKey();
  const state = emptyToken(BINDING.chainId, BINDING.contract, "1");
  const body = intent(state, owner, { intent: "mint" });
  const signature = signIntent(body, owner.secretKey);
  assert.equal(verifySignature(body, signature, owner.publicKey), true);
  assert.equal(verifyAlt(body, signature, owner.publicKey), true);
  assert.equal(Buffer.from(intentMessage(body)).equals(Buffer.from(messageAlt(body))), true);
  const tampered = { ...body, metadata_commitment: "ff" };
  assert.equal(verifySignature(tampered, signature, owner.publicKey), false);
  assert.equal(verifyAlt(tampered, signature, owner.publicKey), false);
});

test("mint, list, buy, and replay follow the state machine", () => {
  const seller = generateSigningKey();
  const buyer = generateSigningKey();
  let state = emptyToken(BINDING.chainId, BINDING.contract, "cell-1");
  const minted = applyIntent(state, intent(state, seller, { intent: "mint", metadata_commitment: "aa" }), signIntent(intent(state, seller, { intent: "mint", metadata_commitment: "aa" }), seller.secretKey), seller.publicKey, NOW, BINDING);
  assert.equal(minted.ok, true);
  assert.equal(minted.state.status, "owned");
  state = minted.state;

  const listedBody = intent(state, seller, { intent: "list", price: 2, metadata_commitment: "aa" });
  const listed = applyIntent(state, listedBody, signIntent(listedBody, seller.secretKey), seller.publicKey, NOW, BINDING);
  assert.equal(listed.ok, true);
  assert.equal(listed.state.status, "listed");
  assert.equal(listed.state.price, 2);
  state = listed.state;

  const stale = applyIntent(state, listedBody, signIntent(listedBody, seller.secretKey), seller.publicKey, NOW, BINDING);
  assert.equal(stale.ok, false);
  assert.equal(stale.reason, "state");

  const replayBody = { ...listedBody, previous_state_hash: state.stateHash };
  const replay = applyIntent(state, replayBody, signIntent(replayBody, seller.secretKey), seller.publicKey, NOW, BINDING);
  assert.equal(replay.reason, "nonce");

  const buyBody = intent(state, buyer, { intent: "buy", to_key_id: buyer.keyId, price: 2, metadata_commitment: "aa" });
  const sellerSig = signIntent(buyBody, seller.secretKey);
  const buyerSig = signIntent(buyBody, buyer.secretKey);
  const bought = applyIntent(state, { ...buyBody, seller_signature_hex: bytesToHexString(sellerSig), seller_public_key_hex: bytesToHexString(seller.publicKey) }, buyerSig, buyer.publicKey, NOW, BINDING);
  assert.equal(bought.ok, true, bought.reason);
  assert.equal(bought.state.ownerKeyId, buyer.keyId);
  assert.equal(bought.state.status, "owned");
  assert.equal(bought.state.price, 0);
});

test("wrong chain, expiry, price, and owner are rejected", () => {
  const owner = generateSigningKey();
  const other = generateSigningKey();
  let state = emptyToken(BINDING.chainId, BINDING.contract, "cell-2");
  const mintBody = intent(state, owner, { intent: "mint" });
  state = applyIntent(state, mintBody, signIntent(mintBody, owner.secretKey), owner.publicKey, NOW, BINDING).state;
  const listBody = intent(state, owner, { intent: "list", price: 1 });
  state = applyIntent(state, listBody, signIntent(listBody, owner.secretKey), owner.publicKey, NOW, BINDING).state;

  const late = { ...intent(state, owner, { intent: "delist" }), expires_at: NOW - 1, created_at: NOW - 2 };
  assert.equal(applyIntent(state, late, signIntent(late, owner.secretKey), owner.publicKey, NOW, BINDING).reason, "expired");

  const wrongChain = { ...intent(state, owner, { intent: "delist" }), chain_id: "midnight:mainnet" };
  assert.equal(applyIntent(state, wrongChain, signIntent(wrongChain, owner.secretKey), owner.publicKey, NOW, BINDING).reason, "binding");

  const badPrice = intent(state, other, { intent: "buy", to_key_id: other.keyId, price: 9 });
  const sellerSig = signIntent(badPrice, owner.secretKey);
  const buyerSig = signIntent(badPrice, other.secretKey);
  const bad = applyIntent(state, { ...badPrice, seller_signature_hex: bytesToHexString(sellerSig), seller_public_key_hex: bytesToHexString(owner.publicKey) }, buyerSig, other.publicKey, NOW, BINDING);
  assert.equal(bad.reason, "price");

  const thief = intent(state, other, { intent: "delist" });
  assert.equal(applyIntent(state, thief, signIntent(thief, other.secretKey), other.publicKey, NOW, BINDING).reason, "owner");
});

test("ML-KEM-768 wraps a backup and is not the owner id", () => {
  const signing = generateSigningKey();
  const encryption = generateEncryptionKey();
  const wrapped = wrapSigningSecret(signing.secretKey, encryption.publicKey);
  const opened = openEncapsulation(wrapped.cipherText, encryption.secretKey);
  assert.equal(Buffer.from(opened).equals(Buffer.from(wrapped.sharedSecret)), true);
  const record = publicOwnerRecord(signing, encryption, "mn_addr_preview_example");
  assert.equal(record.signature_algorithm, "ML-DSA-65");
  assert.equal(record.owner_key_id, signing.keyId);
  assert.notEqual(record.encryption_public_key_hex.length, 0);
  assert.equal(record.owner_key_id.startsWith("qht:key:"), true);
});

test("published vector verifies without the secret key", () => {
  const vector = JSON.parse(readFileSync(new URL("./vector.json", import.meta.url), "utf8"));
  const owner = generateSigningKey(new Uint8Array(32).fill(7));
  assert.equal(owner.keyId, vector.keyId);
  const state = emptyToken(BINDING.chainId, BINDING.contract, "vector-1");
  const body = intent(state, owner, { intent: "mint", metadata_commitment: "aa" });
  body.expires_at = 1764543600;
  body.created_at = 1764540000;
  assert.equal(verifySignature(body, hexToBytes(vector.signature), hexToBytes(vector.publicKey)), true);
  assert.equal(verifyAlt(body, hexToBytes(vector.signature), hexToBytes(vector.publicKey)), true);
});
