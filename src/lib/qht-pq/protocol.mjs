import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { canonicalJson } from "./canonical.mjs";

export const PROTOCOL = "qht-pq-1";
export const VERSION = 1;
export const CONTEXT = new TextEncoder().encode("qht-pq-1");
const DOMAIN = new TextEncoder().encode("QHT-PQ-1\0");

const INTENTS = new Set(["mint", "transfer", "list", "delist", "buy", "claim", "revoke", "rotate"]);

export function bytesToHexString(bytes) {
  return bytesToHex(bytes);
}

export function keyIdFromPublicKey(publicKey) {
  return `qht:key:${bytesToHex(sha256(publicKey))}`;
}

export function generateSigningKey(seed) {
  const keys = seed ? ml_dsa65.keygen(seed) : ml_dsa65.keygen();
  return {
    algorithm: "ML-DSA-65",
    publicKey: keys.publicKey,
    secretKey: keys.secretKey,
    keyId: keyIdFromPublicKey(keys.publicKey),
  };
}

export function generateEncryptionKey(seed) {
  const keys = seed ? ml_kem768.keygen(seed) : ml_kem768.keygen();
  return {
    algorithm: "ML-KEM-768",
    publicKey: keys.publicKey,
    secretKey: keys.secretKey,
  };
}

/** Local backup of a signing secret. This is not the owner identity. */
export function wrapSigningSecret(signingSecret, encapsulationKey) {
  const encapsulated = ml_kem768.encapsulate(encapsulationKey);
  return { cipherText: encapsulated.cipherText, sharedSecret: encapsulated.sharedSecret, secretLength: signingSecret.length };
}

export function openEncapsulation(cipherText, decapsulationKey) {
  return ml_kem768.decapsulate(cipherText, decapsulationKey);
}

export function intentMessage(intent) {
  const body = new TextEncoder().encode(canonicalJson(intent));
  const message = new Uint8Array(DOMAIN.length + body.length);
  message.set(DOMAIN, 0);
  message.set(body, DOMAIN.length);
  return message;
}

export function signIntent(intent, secretKey) {
  assertIntentShape(intent);
  return ml_dsa65.sign(intentMessage(intent), secretKey, { context: CONTEXT });
}

export function verifySignature(intent, signature, publicKey) {
  try {
    assertIntentShape(intent);
    return ml_dsa65.verify(signature, intentMessage(intent), publicKey, { context: CONTEXT });
  } catch {
    return false;
  }
}

function assertIntentShape(intent) {
  if (!intent || intent.protocol !== PROTOCOL || intent.version !== VERSION) throw new Error("protocol");
  if (!INTENTS.has(intent.intent)) throw new Error("intent");
  for (const field of ["chain_id", "contract", "token_id", "from_key_id", "to_key_id", "previous_state_hash", "metadata_commitment"]) {
    if (typeof intent[field] !== "string" || intent[field].length === 0) throw new Error(field);
  }
  for (const field of ["nonce", "expires_at", "created_at", "price"]) {
    if (!Number.isSafeInteger(intent[field]) || intent[field] < 0) throw new Error(field);
  }
  if (intent.created_at > intent.expires_at) throw new Error("expiry");
}

export function emptyToken(chainId, contract, tokenId) {
  const base = {
    protocol: PROTOCOL,
    version: VERSION,
    chainId,
    contract,
    tokenId,
    status: "unminted",
    ownerKeyId: "",
    nonce: 0,
    metadataCommitment: "00",
    price: 0,
  };
  return { ...base, stateHash: stateHash(base) };
}

function stateHash(state) {
  const body = canonicalJson({
    protocol: state.protocol,
    version: state.version,
    chainId: state.chainId,
    contract: state.contract,
    tokenId: state.tokenId,
    status: state.status,
    ownerKeyId: state.ownerKeyId,
    nonce: state.nonce,
    metadataCommitment: state.metadataCommitment,
    price: state.price,
  });
  return bytesToHex(sha256(new TextEncoder().encode(body)));
}

function fail(reason) {
  return { ok: false, reason, state: null };
}

/**
 * Apply one verified intent. The caller passes the public key that produced `signature`.
 * `now` is unix seconds. Binding fixes chain and contract so a signature cannot move chains.
 */
export function applyIntent(state, intent, signature, publicKey, now, binding) {
  const signed = withoutSellerMaterial(intent);
  if (signed.chain_id !== binding.chainId || signed.contract !== binding.contract) return fail("binding");
  if (signed.token_id !== state.tokenId || state.chainId !== binding.chainId || state.contract !== binding.contract) return fail("token");
  if (now > signed.expires_at) return fail("expired");
  if (signed.previous_state_hash !== state.stateHash) return fail("state");
  if (signed.nonce !== state.nonce) return fail("nonce");
  if (keyIdFromPublicKey(publicKey) !== signed.from_key_id) return fail("signer");
  if (!verifySignature(signed, signature, publicKey)) return fail("signature");

  const next = {
    protocol: state.protocol,
    version: state.version,
    chainId: state.chainId,
    contract: state.contract,
    tokenId: state.tokenId,
    status: state.status,
    ownerKeyId: state.ownerKeyId,
    nonce: state.nonce + 1,
    metadataCommitment: signed.metadata_commitment,
    price: state.price,
  };

  const ownerSigned = signed.intent === "list" || signed.intent === "delist" || signed.intent === "transfer" || signed.intent === "rotate" || signed.intent === "revoke" || signed.intent === "claim";
  if (ownerSigned && signed.from_key_id !== state.ownerKeyId) return fail("owner");

  if (signed.intent === "mint") {
    if (state.status !== "unminted") return fail("transition");
    next.status = "owned";
    next.ownerKeyId = signed.from_key_id;
    next.price = 0;
  } else if (signed.intent === "list") {
    if (state.status !== "owned") return fail("transition");
    if (signed.price < 1) return fail("price");
    next.status = "listed";
    next.price = signed.price;
  } else if (signed.intent === "delist") {
    if (state.status !== "listed") return fail("transition");
    next.status = "owned";
    next.price = 0;
  } else if (signed.intent === "transfer" || signed.intent === "rotate") {
    if (state.status !== "owned") return fail("transition");
    if (signed.to_key_id === signed.from_key_id) return fail("recipient");
    next.status = "owned";
    next.ownerKeyId = signed.to_key_id;
    next.price = 0;
  } else if (signed.intent === "buy") {
    if (state.status !== "listed") return fail("transition");
    if (signed.price !== state.price) return fail("price");
    if (signed.from_key_id !== signed.to_key_id) return fail("buyer");
    if (typeof intent.seller_signature_hex !== "string" || typeof intent.seller_public_key_hex !== "string") return fail("seller_signature");
    let sellerSig;
    let sellerKey;
    try {
      sellerSig = hexToBytes(intent.seller_signature_hex);
      sellerKey = hexToBytes(intent.seller_public_key_hex);
    } catch {
      return fail("seller_signature");
    }
    if (keyIdFromPublicKey(sellerKey) !== state.ownerKeyId) return fail("seller");
    if (!verifySignature(signed, sellerSig, sellerKey)) return fail("seller_signature");
    next.status = "owned";
    next.ownerKeyId = signed.to_key_id;
    next.price = 0;
  } else if (signed.intent === "revoke") {
    if (state.status !== "owned" && state.status !== "listed") return fail("transition");
    next.status = "revoked";
    next.price = 0;
  } else if (signed.intent === "claim") {
    if (state.status !== "owned" && state.status !== "listed") return fail("transition");
    next.status = state.status;
  } else {
    return fail("intent");
  }

  next.stateHash = stateHash(next);
  return { ok: true, reason: "", state: next };
}

function withoutSellerMaterial(intent) {
  const copy = { ...intent };
  delete copy.seller_signature_hex;
  delete copy.seller_public_key_hex;
  delete copy.seller_ed25519_hex;
  delete copy.seller_ed25519_public_hex;
  return copy;
}

export function publicOwnerRecord(signing, encryption, classicalAccount) {
  return {
    owner_key_id: signing.keyId,
    signature_algorithm: "ML-DSA-65",
    public_key_hex: bytesToHex(signing.publicKey),
    encryption_algorithm: "ML-KEM-768",
    encryption_public_key_hex: bytesToHex(encryption.publicKey),
    classical_chain_account: classicalAccount || "",
  };
}

export { hexToBytes };
