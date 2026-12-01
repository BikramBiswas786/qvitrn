import { applyIntent, emptyToken } from "./protocol.mjs";
import { hybridPublicKeys, signHybrid, verifyHybrid } from "./hybrid-sign.mjs";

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

/** Ownership transition. ML-DSA alone is not enough. */
export function applyHybrid(state, intent, signatures, publicKeys, now, binding) {
  phraseRejected(intent?.metadata_commitment);
  const profile = assertDual(signatures, publicKeys);
  if (profile) return { ok: false, reason: profile, state: null };
  if (!verifyHybrid(intent, signatures, publicKeys)) return { ok: false, reason: "hybrid_signature", state: null };
  return applyIntent(state, intent, signatures.mlDsa, publicKeys.mlDsa, now, binding);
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
