import { bytesToHex } from "@noble/hashes/utils.js";
import {
  applyIntent,
  emptyToken,
  generateEncryptionKey,
  generateSigningKey,
  publicOwnerRecord,
  signIntent,
  verifySignature,
} from "./protocol.mjs";

export function createDeskKey() {
  const signing = generateSigningKey();
  const encryption = generateEncryptionKey();
  return {
    signing: {
      keyId: signing.keyId,
      publicKeyHex: bytesToHex(signing.publicKey),
    },
    encryption: {
      publicKeyHex: bytesToHex(encryption.publicKey),
    },
    record: publicOwnerRecord(signing, encryption, ""),
    _signing: signing,
  };
}

export function demoTransfer() {
  const alice = generateSigningKey();
  const bob = generateSigningKey();
  const binding = { chainId: "midnight:preview", contract: "671410eb82d1d8b5207972c0f8831dda380be6b61bb287d56ff93bd040d07006" };
  const now = Math.floor(Date.now() / 1000);
  let state = emptyToken(binding.chainId, binding.contract, "demo");
  const mint = {
    protocol: "qht-pq-1",
    version: 1,
    intent: "mint",
    chain_id: binding.chainId,
    contract: binding.contract,
    token_id: "demo",
    from_key_id: alice.keyId,
    to_key_id: alice.keyId,
    nonce: state.nonce,
    expires_at: now + 600,
    created_at: now,
    previous_state_hash: state.stateHash,
    metadata_commitment: "11",
    price: 0,
  };
  const minted = applyIntent(state, mint, signIntent(mint, alice.secretKey), alice.publicKey, now, binding);
  state = minted.state;
  const move = {
    ...mint,
    intent: "transfer",
    to_key_id: bob.keyId,
    nonce: state.nonce,
    previous_state_hash: state.stateHash,
    metadata_commitment: "22",
  };
  const signature = signIntent(move, alice.secretKey);
  const moved = applyIntent(state, move, signature, alice.publicKey, now, binding);
  const tampered = { ...move, metadata_commitment: "ff" };
  return {
    ok: moved.ok,
    ownerIsBob: moved.state?.ownerKeyId === bob.keyId,
    tamperRejected: verifySignature(tampered, signature, alice.publicKey) === false,
    alice: alice.keyId,
    bob: bob.keyId,
    publicBytes: alice.publicKey.length,
    signatureBytes: signature.length,
  };
}

export { bytesToHex };
