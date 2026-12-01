import { ed25519 } from "@noble/curves/ed25519.js";
import { hexToBytes } from "@noble/hashes/utils.js";
import { hybridPublicKeys, signHybrid, verifyHybrid } from "./hybrid-sign.mjs";
import { applyIntent, emptyToken, intentMessage } from "./protocol.mjs";

/**
 * QHT-PQ-1 hybrid token standard.
 * Ownership is a dual signature: ML-DSA-65 and Ed25519 over the same intent.
 * The file key is ML-KEM-768 and X25519, combined with HKDF-SHA-384, then AES-256-GCM.
 * A word phrase hashed with SHA-256 is not an owner key.
 * A chain account is not an owner key.
 * This is not an MIP. The chain transaction may still be classical.
 */
export const STANDARD = {
  id: "qht-pq-1",
  version: 1,
  profiles: {
    signature: { pq: "ML-DSA-65", pqPublic: 1952, pqSignature: 3309, classic: "Ed25519", classicPublic: 32, classicSignature: 64, rule: "both" },
    kem: { pq: "ML-KEM-768", classic: "X25519", combiner: "HKDF-SHA-384", ikm: "ss_pq || ss_classic" },
    aead: "AES-256-GCM",
  },
  states: ["unminted", "owned", "listed", "revoked"],
  intents: ["mint", "transfer", "list", "delist", "buy", "claim", "revoke", "rotate"],
  publicFields: ["protocol", "version", "chainId", "contract", "tokenId", "status", "ownerKeyId", "nonce", "metadataCommitment", "price"],
  neverPublic: ["secretKey", "phrase", "plaintext", "sharedSecret", "seed"],
  conformance: { L2: "dual signature on every ownership change", L3: "hybrid encryption of the artifact", L4: "two-of-three recovery and a timelock" },
  governance: {
    change: "A behavior change requires version + 1 and a new test vector in this repository.",
    not: "Not an MIP. Not a chain-account standard. Not phrase ownership.",
  },
};

export function phraseRejected(value) {
  if (typeof value !== "string") return;
  const words = value.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 12) throw new Error("A word phrase is not an owner key");
}

export function assertAdapter(adapter) {
  if (!adapter || typeof adapter.chainId !== "string" || typeof adapter.contract !== "string") throw new Error("adapter identity");
  if (adapter.ownerSource === "phrase") throw new Error("phrase is not an owner");
  if (adapter.chainAccountIsOwner === true) throw new Error("chain account is not the token owner");
  if (typeof adapter.verifiesPqSignatures !== "boolean") throw new Error("adapter must declare verifiesPqSignatures");
  if (adapter.verifiesPqSignatures === true && typeof adapter.verify !== "function") {
    throw new Error("adapter claims post-quantum verification without a verifier");
  }
  return true;
}

export function publicView(state) {
  const view = {};
  for (const field of STANDARD.publicFields) view[field] = state[field];
  return view;
}

function assertDual(signatures, publicKeys) {
  if (!(publicKeys?.mlDsa instanceof Uint8Array) || publicKeys.mlDsa.length !== 1952) return "profile";
  if (!(publicKeys?.ed25519 instanceof Uint8Array) || publicKeys.ed25519.length !== 32) return "profile";
  if (!(signatures?.mlDsa instanceof Uint8Array) || signatures.mlDsa.length !== 3309) return "profile";
  if (!(signatures?.ed25519 instanceof Uint8Array) || signatures.ed25519.length !== 64) return "profile";
  return "";
}

function signedBody(intent) {
  const copy = { ...intent };
  delete copy.seller_signature_hex;
  delete copy.seller_public_key_hex;
  delete copy.seller_ed25519_hex;
  delete copy.seller_ed25519_public_hex;
  return copy;
}

/** Ownership transition. ML-DSA alone is not enough. Seller material is not inside the signed body. */
export function applyHybrid(state, intent, signatures, publicKeys, now, binding) {
  phraseRejected(intent?.metadata_commitment);
  const body = signedBody(intent);
  const profile = assertDual(signatures, publicKeys);
  if (profile) return { ok: false, reason: profile, state: null };
  if (!verifyHybrid(body, signatures, publicKeys)) return { ok: false, reason: "hybrid_signature", state: null };
  if (body.intent === "buy") {
    const sellerClassic = sellerEd25519Ok(body, intent);
    if (!sellerClassic.ok) return { ok: false, reason: sellerClassic.reason, state: null };
  }
  return applyIntent(state, body.intent === "buy" ? intent : body, signatures.mlDsa, publicKeys.mlDsa, now, binding);
}

function sellerEd25519Ok(body, submitted) {
  if (typeof submitted.seller_ed25519_hex !== "string" || typeof submitted.seller_ed25519_public_hex !== "string") {
    return { ok: false, reason: "seller_hybrid" };
  }
  try {
    const signature = hexToBytes(submitted.seller_ed25519_hex);
    const publicKey = hexToBytes(submitted.seller_ed25519_public_hex);
    if (signature.length !== 64 || publicKey.length !== 32) return { ok: false, reason: "seller_hybrid" };
    if (!ed25519.verify(signature, intentMessage(body), publicKey)) return { ok: false, reason: "seller_hybrid" };
  } catch {
    return { ok: false, reason: "seller_hybrid" };
  }
  return { ok: true, reason: "" };
}

export function hybridMint({ chainId, contract, tokenId, owner, now, metadataCommitment }) {
  phraseRejected(metadataCommitment);
  const state = emptyToken(chainId, contract, tokenId);
  const intent = {
    protocol: STANDARD.id,
    version: STANDARD.version,
    intent: "mint",
    chain_id: chainId,
    contract,
    token_id: tokenId,
    from_key_id: owner.pq.keyId,
    to_key_id: owner.pq.keyId,
    nonce: 0,
    expires_at: now + 600,
    created_at: now,
    previous_state_hash: state.stateHash,
    metadata_commitment: metadataCommitment,
    price: 0,
  };
  const signatures = signHybrid(intent, owner);
  return {
    intent,
    signatures,
    publicKeys: hybridPublicKeys(owner),
    result: applyHybrid(state, intent, signatures, hybridPublicKeys(owner), now, { chainId, contract }),
  };
}
