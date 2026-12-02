import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import {
  bindProfile,
  canonicalBody,
  conformanceOfficer,
  conformanceOfficer2,
  messageOf,
  profileKeyId,
  publicKeysOf,
  signProfile,
  signToken,
  verifyProfile,
  verifyToken,
} from "./keys.mjs";

export const PROFILES = {
  "qvitrn-token-1": {
    assetClass: "fungible",
    pq: "ml-dsa-65",
    enforcement: "application",
    status: "reference",
    changesBalances: true,
  },
  "qvitrn-nft-1": {
    assetClass: "nft",
    pq: "ml-dsa-65",
    enforcement: "application",
    status: "reference",
    changesBalances: false,
  },
  "qvitrn-sft-1": {
    assetClass: "sft",
    pq: "ml-dsa-65",
    enforcement: "application",
    status: "reference",
    changesBalances: true,
  },
  "qvitrn-data-1": {
    assetClass: "data",
    pq: "ml-dsa-65",
    enforcement: "application",
    status: "reference",
    changesBalances: false,
  },
  "qvitrn-token-pretzel-1": {
    assetClass: "fungible",
    pq: "pretzel",
    enforcement: "none",
    status: "not-implemented",
    note: "Experimental and unaudited. Not a replacement for qvitrn-token-1. Not equal to ML-DSA-65.",
  },
  "qvitrn-token-proof-1": {
    assetClass: "fungible",
    pq: "ml-dsa-65",
    enforcement: "none",
    status: "not-implemented",
    note: "Proof-wrapped verification is the production target. It is not built.",
  },
  "qvitrn-token-rev-1": {
    assetClass: "fungible",
    pq: "none",
    enforcement: "rev-proof",
    status: "interim",
    note: "REV plus Ed25519. REV is not ML-DSA.",
  },
};

const HEX64 = /^[0-9a-f]{64}$/;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const AMOUNT = /^(0|[1-9][0-9]{0,77})$/;
const LABEL = /^[a-z0-9][a-z0-9._-]{0,31}$/;
const NOW = 1_700_000_000;

const NFT_INTENTS = new Set(["mint", "transfer", "burn", "approve", "lock", "unlock", "metadata", "rights"]);
const SFT_INTENTS = new Set(["issue", "transfer", "burn"]);
const DATA_INTENTS = new Set(["anchor", "transfer", "revoke", "supersede", "rights"]);

function fail(reason) {
  return { ok: false, reason, state: null };
}

function hashState(profile, fields) {
  const body = canonicalBody({ standard: profile, version: 1, ...fields });
  return bytesToHex(sha256(new TextEncoder().encode(body)));
}

function rejectPhrase(value) {
  if (typeof value === "string" && value.trim().split(/\s+/).filter(Boolean).length >= 12) {
    throw new Error("A word phrase is not an id");
  }
}

function deskId(profile, officerKeyIds, threshold) {
  const officers = [...officerKeyIds].sort();
  const body = canonicalBody({ standard: profile, threshold, officers });
  return `qvitrn:desk:${bytesToHex(sha256(new TextEncoder().encode(body)))}`;
}

function requireId(value, label) {
  rejectPhrase(value);
  if (typeof value !== "string" || !TOKEN.test(value)) throw new Error(label);
}

function commit(value, label) {
  if (typeof value !== "string" || !HEX64.test(value)) throw new Error(label);
  return value;
}

export function openCollection({ chainId, contract, assetId, name, commitment, officerKeyIds, threshold = 1 }) {
  requireId(assetId, "asset");
  if (typeof name !== "string" || name.length < 1 || name.length > 64) throw new Error("name");
  commit(commitment, "commitment");
  if (!Array.isArray(officerKeyIds) || officerKeyIds.length < threshold || threshold < 1) throw new Error("threshold");
  const officers = [...officerKeyIds].sort();
  if (new Set(officers).size !== officers.length) throw new Error("duplicate officer");
  const fields = {
    kind: "nft",
    chainId,
    contract,
    assetId,
    name,
    commitment,
    treasury: deskId("qvitrn-nft-1", officers, threshold),
    threshold,
    officers,
    tokens: {},
    approvals: {},
    nonces: {},
  };
  fields.nonces[fields.treasury] = 0;
  return { standard: "qvitrn-nft-1", version: 1, ...fields, stateHash: hashState("qvitrn-nft-1", fields) };
}

export function openSemi({ chainId, contract, assetId, name, commitment, officerKeyIds, threshold = 1 }) {
  requireId(assetId, "asset");
  if (typeof name !== "string" || name.length < 1 || name.length > 64) throw new Error("name");
  commit(commitment, "commitment");
  if (!Array.isArray(officerKeyIds) || officerKeyIds.length < threshold || threshold < 1) throw new Error("threshold");
  const officers = [...officerKeyIds].sort();
  if (new Set(officers).size !== officers.length) throw new Error("duplicate officer");
  const fields = {
    kind: "sft",
    chainId,
    contract,
    assetId,
    name,
    commitment,
    treasury: deskId("qvitrn-sft-1", officers, threshold),
    threshold,
    officers,
    supply: {},
    balances: {},
    nonces: {},
  };
  fields.nonces[fields.treasury] = 0;
  return { standard: "qvitrn-sft-1", version: 1, ...fields, stateHash: hashState("qvitrn-sft-1", fields) };
}

export function openData({ chainId, contract, assetId, name, officerKeyIds, threshold = 1 }) {
  requireId(assetId, "asset");
  if (typeof name !== "string" || name.length < 1 || name.length > 64) throw new Error("name");
  if (!Array.isArray(officerKeyIds) || officerKeyIds.length < threshold || threshold < 1) throw new Error("threshold");
  const officers = [...officerKeyIds].sort();
  if (new Set(officers).size !== officers.length) throw new Error("duplicate officer");
  const fields = {
    kind: "data",
    chainId,
    contract,
    assetId,
    name,
    treasury: deskId("qvitrn-data-1", officers, threshold),
    threshold,
    officers,
    records: {},
    nonces: {},
  };
  fields.nonces[fields.treasury] = 0;
  return { standard: "qvitrn-data-1", version: 1, ...fields, stateHash: hashState("qvitrn-data-1", fields) };
}

function hasText(value) {
  return typeof value === "string" && value.length > 0;
}

function bump(nonces, keyId) {
  return { ...nonces, [keyId]: (nonces[keyId] || 0) + 1 };
}

function authorized(profile, intent, approvals, allowed, need) {
  if (!Array.isArray(approvals)) return "threshold";
  const used = new Set();
  for (const approval of approvals) {
    if (!(approval.publicKeys?.mlDsa instanceof Uint8Array)) return "signer";
    if (!allowed.includes(approval.keyId) || used.has(approval.keyId)) return used.has(approval.keyId) ? "duplicate" : "officer";
    if (!(approval.publicKeys?.ed25519 instanceof Uint8Array)) return "signer";
    let bound = "";
    try {
      bound = profileKeyId(profile, approval.publicKeys.mlDsa, approval.publicKeys.ed25519);
    } catch {
      return "signer";
    }
    if (bound !== approval.keyId) return "signer";
    if (!verifyProfile(intent, approval.signatures, approval.publicKeys, profile)) return "hybrid_signature";
    used.add(approval.keyId);
  }
  if (used.size < need) return "threshold";
  return "";
}

function windowOk(intent, now) {
  if (!Number.isSafeInteger(intent.nonce) || intent.nonce < 0) return "nonce";
  if (!Number.isSafeInteger(intent.created_at) || !Number.isSafeInteger(intent.expires_at) || !Number.isSafeInteger(now)) return "expired";
  if (now > intent.expires_at || intent.created_at > intent.expires_at) return "expired";
  return "";
}

function bindOk(state, intent) {
  if (intent.chain_id !== state.chainId || intent.contract !== state.contract || intent.asset_id !== state.assetId) return "binding";
  if (intent.previous_state_hash !== state.stateHash) return "state";
  if (intent.enforcement !== "application" && intent.enforcement !== "rev-proof") return "enforcement";
  if (intent.asset_class !== state.kind) return "class";
  return "";
}

/** A signed pq-proof or native-circuit intent cannot be replayed as application. */
export function refuseDowngrade(signedMode, claimedMode, policyAllows = false) {
  if (signedMode === claimedMode) return "";
  if ((signedMode === "pq-proof" || signedMode === "native-circuit") && !policyAllows) return "downgrade";
  return "enforcement";
}

function signerOf(intent) {
  return intent.spender_key_id || intent.from_key_id;
}

function authSpender(state, intent, approvals) {
  const spender = signerOf(intent);
  if (!hasText(spender)) return { error: fail("field") };
  if ((state.nonces[spender] || 0) !== intent.nonce) return { error: fail("nonce") };
  const desk = spender === state.treasury;
  const allowed = desk ? state.officers : [spender];
  const need = desk ? state.threshold : 1;
  const auth = authorized(state.standard, intent, approvals, allowed, need);
  if (auth) return { error: fail(auth) };
  return { spender };
}

function seal(profile, fields) {
  return { standard: profile, version: 1, ...fields, stateHash: hashState(profile, fields) };
}

function baseIntent(intent, allowed) {
  const keys = ["chain_id", "contract", "asset_id", "previous_state_hash", "from_key_id", "token_id", ...allowed];
  return keys.some((key) => !hasText(intent[key]));
}

export function applyNft(state, intent, approvals, now) {
  if (!intent || intent.standard !== "qvitrn-nft-1" || intent.version !== 1 || state.standard !== "qvitrn-nft-1") return fail("standard");
  if (!NFT_INTENTS.has(intent.intent)) return fail("intent");
  if (Object.hasOwn(intent, "content")) return fail("content");
  const extra = [];
  if (intent.intent === "mint" || intent.intent === "transfer" || intent.intent === "approve") extra.push("to_key_id");
  if (intent.intent === "metadata") extra.push("metadata");
  if (intent.intent === "rights") extra.push("rights");
  if (baseIntent(intent, extra)) return fail("field");
  if (!TOKEN.test(intent.token_id)) return fail("token");
  const timing = windowOk(intent, now);
  if (timing) return fail(timing);
  const bound = bindOk(state, intent);
  if (bound) return fail(bound);
  const spent = authSpender(state, intent, approvals);
  if (spent.error) return spent.error;

  const next = {
    kind: state.kind,
    chainId: state.chainId,
    contract: state.contract,
    assetId: state.assetId,
    name: state.name,
    commitment: state.commitment,
    treasury: state.treasury,
    threshold: state.threshold,
    officers: state.officers,
    tokens: { ...state.tokens },
    approvals: { ...state.approvals },
    nonces: bump(state.nonces, spent.spender),
  };
  const token = state.tokens[intent.token_id];

  if (intent.intent === "mint") {
    if (spent.spender !== state.treasury) return fail("owner");
    if (token) return fail("token");
    if (!HEX64.test(intent.metadata || "") || !HEX64.test(intent.rights || "")) return fail("commitment");
    next.tokens[intent.token_id] = { owner: intent.to_key_id, metadata: intent.metadata, rights: intent.rights, locked: false };
    if (next.nonces[intent.to_key_id] === undefined) next.nonces[intent.to_key_id] = 0;
  } else if (!token) {
    return fail("token");
  } else if (intent.intent === "lock" || intent.intent === "unlock") {
    if (token.owner !== intent.from_key_id || spent.spender !== token.owner) return fail("owner");
    if (intent.intent === "lock" && token.locked) return fail("locked");
    if (intent.intent === "unlock" && !token.locked) return fail("locked");
    next.tokens[intent.token_id] = { ...token, locked: intent.intent === "lock" };
  } else if (token.locked) {
    return fail("locked");
  } else if (intent.intent === "approve") {
    if (token.owner !== intent.from_key_id || spent.spender !== token.owner) return fail("owner");
    next.approvals[intent.token_id] = intent.to_key_id;
  } else if (intent.intent === "transfer") {
    if (token.owner !== intent.from_key_id) return fail("owner");
    if (intent.to_key_id === token.owner) return fail("recipient");
    if (spent.spender !== token.owner && state.approvals[intent.token_id] !== spent.spender) return fail("owner");
    next.tokens[intent.token_id] = { ...token, owner: intent.to_key_id };
    delete next.approvals[intent.token_id];
    if (next.nonces[intent.to_key_id] === undefined) next.nonces[intent.to_key_id] = 0;
  } else if (intent.intent === "burn") {
    if (token.owner !== intent.from_key_id || spent.spender !== token.owner) return fail("owner");
    delete next.tokens[intent.token_id];
    delete next.approvals[intent.token_id];
  } else if (intent.intent === "metadata" || intent.intent === "rights") {
    if (token.owner !== intent.from_key_id || spent.spender !== token.owner) return fail("owner");
    const value = intent.intent === "metadata" ? intent.metadata : intent.rights;
    if (!HEX64.test(value)) return fail("commitment");
    next.tokens[intent.token_id] = { ...token, [intent.intent]: value };
  } else {
    return fail("intent");
  }
  return { ok: true, reason: "", state: seal("qvitrn-nft-1", next) };
}

function amountOk(value) {
  return typeof value === "string" && AMOUNT.test(value) && value !== "0";
}

function addU(left, right) {
  return (BigInt(left) + BigInt(right)).toString();
}

function subU(left, right) {
  return (BigInt(left) - BigInt(right)).toString();
}

function bal(state, tokenId, keyId) {
  return state.balances[tokenId]?.[keyId] || "0";
}

function setBal(balances, tokenId, keyId, amount) {
  const book = { ...(balances[tokenId] || {}) };
  if (amount === "0") delete book[keyId];
  else book[keyId] = amount;
  const next = { ...balances };
  if (Object.keys(book).length === 0) delete next[tokenId];
  else next[tokenId] = book;
  return next;
}

export function applySemi(state, intent, approvals, now) {
  if (!intent || intent.standard !== "qvitrn-sft-1" || intent.version !== 1 || state.standard !== "qvitrn-sft-1") return fail("standard");
  if (!SFT_INTENTS.has(intent.intent)) return fail("intent");
  const extra = intent.intent === "transfer" ? ["to_key_id"] : [];
  if (baseIntent(intent, extra)) return fail("field");
  if (!TOKEN.test(intent.token_id)) return fail("token");
  if (!amountOk(intent.amount)) return fail("amount");
  const timing = windowOk(intent, now);
  if (timing) return fail(timing);
  const bound = bindOk(state, intent);
  if (bound) return fail(bound);
  const spent = authSpender(state, intent, approvals);
  if (spent.error) return spent.error;

  const next = {
    kind: state.kind,
    chainId: state.chainId,
    contract: state.contract,
    assetId: state.assetId,
    name: state.name,
    commitment: state.commitment,
    treasury: state.treasury,
    threshold: state.threshold,
    officers: state.officers,
    supply: { ...state.supply },
    balances: { ...state.balances },
    nonces: bump(state.nonces, spent.spender),
  };

  if (intent.intent === "issue") {
    if (spent.spender !== state.treasury || intent.from_key_id !== state.treasury) return fail("owner");
    next.supply[intent.token_id] = addU(state.supply[intent.token_id] || "0", intent.amount);
    next.balances = setBal(next.balances, intent.token_id, state.treasury, addU(bal(state, intent.token_id, state.treasury), intent.amount));
  } else if (intent.intent === "transfer" || intent.intent === "burn") {
    if (intent.from_key_id !== spent.spender) return fail("owner");
    if (BigInt(bal(state, intent.token_id, intent.from_key_id)) < BigInt(intent.amount)) return fail("balance");
    if (intent.intent === "transfer" && intent.to_key_id === intent.from_key_id) return fail("recipient");
    next.balances = setBal(next.balances, intent.token_id, intent.from_key_id, subU(bal(state, intent.token_id, intent.from_key_id), intent.amount));
    if (intent.intent === "transfer") {
      next.balances = setBal(next.balances, intent.token_id, intent.to_key_id, addU(bal(next, intent.token_id, intent.to_key_id), intent.amount));
      if (next.nonces[intent.to_key_id] === undefined) next.nonces[intent.to_key_id] = 0;
    } else {
      const left = subU(state.supply[intent.token_id] || "0", intent.amount);
      if (left === "0") delete next.supply[intent.token_id];
      else next.supply[intent.token_id] = left;
    }
  } else {
    return fail("intent");
  }
  return { ok: true, reason: "", state: seal("qvitrn-sft-1", next) };
}

function dataRecord(intent) {
  if (Object.hasOwn(intent, "content") || Object.hasOwn(intent, "plaintext")) return "content";
  if (intent.hash_algorithm !== "sha-256") return "hash";
  if (!HEX64.test(intent.content_hash || "")) return "hash";
  if (typeof intent.byte_length !== "string" || !AMOUNT.test(intent.byte_length)) return "field";
  if (typeof intent.package !== "string" || !LABEL.test(intent.package)) return "field";
  if (intent.encryption === "ml-dsa-65" || intent.encryption === "ed25519" || !LABEL.test(intent.encryption || "")) return "profile";
  for (const key of ["locator_commitment", "access_policy", "recovery_policy", "rights"]) {
    if (!HEX64.test(intent[key] || "")) return "commitment";
  }
  return "";
}

export function applyData(state, intent, approvals, now) {
  if (!intent || intent.standard !== "qvitrn-data-1" || intent.version !== 1 || state.standard !== "qvitrn-data-1") return fail("standard");
  if (!DATA_INTENTS.has(intent.intent)) return fail("intent");
  if (Object.hasOwn(intent, "content") || Object.hasOwn(intent, "plaintext")) return fail("content");
  const extra = [];
  if (intent.intent === "anchor") extra.push("to_key_id", "content_hash", "hash_algorithm", "byte_length", "package", "encryption", "locator_commitment", "access_policy", "recovery_policy", "rights");
  if (intent.intent === "transfer") extra.push("to_key_id");
  if (intent.intent === "supersede") extra.push("superseded_by");
  if (intent.intent === "rights") extra.push("rights");
  if (baseIntent(intent, extra)) return fail("field");
  if (!TOKEN.test(intent.token_id)) return fail("token");
  const timing = windowOk(intent, now);
  if (timing) return fail(timing);
  const bound = bindOk(state, intent);
  if (bound) return fail(bound);
  const spent = authSpender(state, intent, approvals);
  if (spent.error) return spent.error;

  const next = {
    kind: state.kind,
    chainId: state.chainId,
    contract: state.contract,
    assetId: state.assetId,
    name: state.name,
    treasury: state.treasury,
    threshold: state.threshold,
    officers: state.officers,
    records: { ...state.records },
    nonces: bump(state.nonces, spent.spender),
  };
  const row = state.records[intent.token_id];

  if (intent.intent === "anchor") {
    if (spent.spender !== state.treasury) return fail("owner");
    if (row) return fail("token");
    const reason = dataRecord(intent);
    if (reason) return fail(reason);
    next.records[intent.token_id] = {
      owner: intent.to_key_id,
      contentHash: intent.content_hash,
      hashAlgorithm: "sha-256",
      byteLength: intent.byte_length,
      package: intent.package,
      encryption: intent.encryption,
      locator: intent.locator_commitment,
      accessPolicy: intent.access_policy,
      recoveryPolicy: intent.recovery_policy,
      rights: intent.rights,
      status: "active",
    };
    if (next.nonces[intent.to_key_id] === undefined) next.nonces[intent.to_key_id] = 0;
  } else if (!row) {
    return fail("token");
  } else if (row.owner !== intent.from_key_id || spent.spender !== row.owner) {
    return fail("owner");
  } else if (intent.intent === "transfer") {
    if (row.status !== "active") return fail("status");
    if (intent.to_key_id === row.owner) return fail("recipient");
    next.records[intent.token_id] = { ...row, owner: intent.to_key_id };
    if (next.nonces[intent.to_key_id] === undefined) next.nonces[intent.to_key_id] = 0;
  } else if (intent.intent === "revoke" || intent.intent === "supersede") {
    if (row.status !== "active") return fail("status");
    if (intent.intent === "revoke") next.records[intent.token_id] = { ...row, status: "revoked" };
    else {
      if (!TOKEN.test(intent.superseded_by || "")) return fail("token");
      next.records[intent.token_id] = { ...row, status: "superseded", supersededBy: intent.superseded_by };
    }
  } else if (intent.intent === "rights") {
    if (row.status !== "active") return fail("status");
    if (!HEX64.test(intent.rights)) return fail("commitment");
    next.records[intent.token_id] = { ...row, rights: intent.rights };
  } else {
    return fail("intent");
  }
  return { ok: true, reason: "", state: seal("qvitrn-data-1", next) };
}

export function receiptOf(state, intent, applied) {
  const profile = state.standard;
  const checked = applied.ok === true;
  return {
    profile,
    asset_class: PROFILES[profile]?.assetClass || state.kind,
    pq_algorithm: "ml-dsa-65",
    enforcement: "application",
    pq_signature: checked ? "verified-by-application" : "refused",
    pq_proof: "not-checked",
    ed25519: checked ? "verified-by-application" : "refused",
    rev: "not-checked",
    chain_account_authorization: "classical",
    chain_id: state.chainId,
    contract: state.contract,
    asset_id: state.assetId,
    intent_hash: bytesToHex(sha256(new TextEncoder().encode(canonicalBody(intent)))),
    previous_state_hash: intent.previous_state_hash || "",
    new_state_hash: checked ? applied.state.stateHash : state.stateHash,
    nonce: intent.nonce,
    mainnet_eligible: false,
    limitations: [
      "ML-DSA-65 is checked by the application, not by Compact",
      "The Midnight account that submits the transaction is classical",
      "A data NFT stores a commitment, not the file, and does not prove the file is true or legally owned",
      "This receipt does not say a post-quantum transaction succeeded",
    ],
  };
}

function row(officer, signatures) {
  return { keyId: officer.keyId, publicKeys: publicKeysOf(officer), signatures };
}

function at(base, state, body) {
  return {
    ...base,
    nonce: state.nonces[body.from_key_id] || 0,
    previous_state_hash: state.stateHash,
    from_key_id: body.from_key_id,
    ...body,
  };
}

/**
 * One run a developer can replay.
 * A lab anchors a data commitment. An artist mints an NFT. A batch is a semi-fungible token.
 * Either signature alone does not move any of them. The file itself is not in the state.
 */
export function assetFamily() {
  const artist = bindProfile(conformanceOfficer(), "qvitrn-nft-1");
  const holder = bindProfile(conformanceOfficer2(), "qvitrn-nft-1");
  const lab = bindProfile(conformanceOfficer(), "qvitrn-data-1");
  const desk = bindProfile(conformanceOfficer(), "qvitrn-sft-1");
  const buyer = bindProfile(conformanceOfficer2(), "qvitrn-sft-1");
  const meta = "ab".repeat(32);
  const rights = "cd".repeat(32);
  const content = "ef".repeat(32);
  const locator = "12".repeat(32);
  const access = "34".repeat(32);
  const recovery = "56".repeat(32);
  const chainId = "midnight:preview";
  const contract = "qvitrn-asset-family";

  const collection = openCollection({
    chainId, contract, assetId: "QV-WORK", name: "Work", commitment: meta, officerKeyIds: [artist.keyId], threshold: 1,
  });
  const mint = {
    standard: "qvitrn-nft-1",
    version: 1,
    asset_class: "nft",
    intent: "mint",
    enforcement: "application",
    chain_id: chainId,
    contract,
    asset_id: "QV-WORK",
    token_id: "work-1",
    nonce: 0,
    created_at: NOW,
    expires_at: NOW + 3600,
    previous_state_hash: collection.stateHash,
    from_key_id: collection.treasury,
    to_key_id: holder.keyId,
    metadata: meta,
    rights,
  };
  const mintSig = signProfile(mint, artist, "qvitrn-nft-1");
  const minted = applyNft(collection, mint, [row(artist, mintSig)], NOW);
  const mintOne = { ...mintSig, ed25519: new Uint8Array(64) };
  const refused = applyNft(collection, mint, [row(artist, mintOne)], NOW);
  const transfer = at({
    standard: "qvitrn-nft-1", version: 1, asset_class: "nft", intent: "transfer", enforcement: "application",
    chain_id: chainId, contract, asset_id: "QV-WORK", token_id: "work-1", created_at: NOW, expires_at: NOW + 3600,
  }, minted.state, { from_key_id: holder.keyId, to_key_id: artist.keyId });
  const moved = applyNft(minted.state, transfer, [row(holder, signProfile(transfer, holder, "qvitrn-nft-1"))], NOW);

  const archive = openData({ chainId, contract, assetId: "QV-LAB", name: "Lab notebook", officerKeyIds: [lab.keyId], threshold: 1 });
  const anchor = {
    standard: "qvitrn-data-1",
    version: 1,
    asset_class: "data",
    intent: "anchor",
    enforcement: "application",
    chain_id: chainId,
    contract,
    asset_id: "QV-LAB",
    token_id: "notebook-1",
    nonce: 0,
    created_at: NOW,
    expires_at: NOW + 3600,
    previous_state_hash: archive.stateHash,
    from_key_id: archive.treasury,
    to_key_id: lab.keyId,
    content_hash: content,
    hash_algorithm: "sha-256",
    byte_length: "4096",
    package: "qht-pack-1",
    encryption: "sealed-v1",
    locator_commitment: locator,
    access_policy: access,
    recovery_policy: recovery,
    rights,
  };
  const anchored = applyData(archive, anchor, [row(lab, signProfile(anchor, lab, "qvitrn-data-1"))], NOW);
  const leaked = applyData(archive, { ...anchor, content: "patient record" }, [row(lab, signProfile(anchor, lab, "qvitrn-data-1"))], NOW);
  const revoke = at({
    standard: "qvitrn-data-1", version: 1, asset_class: "data", intent: "revoke", enforcement: "application",
    chain_id: chainId, contract, asset_id: "QV-LAB", token_id: "notebook-1", created_at: NOW, expires_at: NOW + 3600,
  }, anchored.state, { from_key_id: lab.keyId });
  const revoked = applyData(anchored.state, revoke, [row(lab, signProfile(revoke, lab, "qvitrn-data-1"))], NOW);

  const batches = openSemi({
    chainId, contract, assetId: "QV-BATCH", name: "Batch", commitment: meta, officerKeyIds: [desk.keyId], threshold: 1,
  });
  const issue = {
    standard: "qvitrn-sft-1",
    version: 1,
    asset_class: "sft",
    intent: "issue",
    enforcement: "application",
    chain_id: chainId,
    contract,
    asset_id: "QV-BATCH",
    token_id: "lot-7",
    amount: "100",
    nonce: 0,
    created_at: NOW,
    expires_at: NOW + 3600,
    previous_state_hash: batches.stateHash,
    from_key_id: batches.treasury,
  };
  const issued = applySemi(batches, issue, [row(desk, signProfile(issue, desk, "qvitrn-sft-1"))], NOW);
  const pay = at({
    standard: "qvitrn-sft-1", version: 1, asset_class: "sft", intent: "transfer", enforcement: "application",
    chain_id: chainId, contract, asset_id: "QV-BATCH", token_id: "lot-7", amount: "40", created_at: NOW, expires_at: NOW + 3600,
  }, issued.state, { from_key_id: batches.treasury, to_key_id: buyer.keyId });
  const paid = applySemi(issued.state, pay, [row(desk, signProfile(pay, desk, "qvitrn-sft-1"))], NOW);
  const otherLot = { ...pay, token_id: "lot-8" };
  const missed = applySemi(issued.state, otherLot, [row(desk, signProfile(otherLot, desk, "qvitrn-sft-1"))], NOW);

  const fungibleIntent = { ...mint, standard: "qvitrn-token-1" };
  const crossed = verifyToken(fungibleIntent, mintSig, publicKeysOf(artist));
  const nftOnFungibleKeys = verifyProfile(mint, signToken(mint, artist), publicKeysOf(artist), "qvitrn-nft-1");

  return {
    enforcement: "application",
    mainnetEligible: false,
    chainVerifiesMlDsa65: false,
    profiles: PROFILES,
    why: {
      bank: "A treasury cannot pay unless ML-DSA-65 and Ed25519 both sign the same fungible intent.",
      artist: "A unique work is minted, transferred, locked, or burned under that same rule. The file stays off the ledger.",
      lab: "A notebook, a sequence, or a result is anchored as a hash, a length, and a policy. The ledger does not store the file and does not say the file is true.",
      journalist: "An evidence package uses the data profile. Custody can move. The package can be revoked or superseded. That is not a claim of legal title.",
      batch: "A lot, an edition, or a ticket class is a token id plus a quantity. A transfer names the token id. Another lot does not move.",
    },
    nft: {
      minted: minted.ok === true,
      owner: minted.ok ? minted.state.tokens["work-1"].owner : "",
      oneSignature: refused.reason,
      transferred: moved.ok === true,
      stateHash: minted.ok ? minted.state.stateHash : "",
    },
    data: {
      anchored: anchored.ok === true,
      storesContent: anchored.ok ? Object.hasOwn(anchored.state.records["notebook-1"], "content") : true,
      contentHash: anchored.ok ? anchored.state.records["notebook-1"].contentHash : "",
      rawContent: leaked.reason,
      revoked: revoked.ok === true && revoked.state.records["notebook-1"].status === "revoked",
    },
    sft: {
      issued: issued.ok === true,
      paid: paid.ok === true,
      buyerBalance: paid.ok ? paid.state.balances["lot-7"][buyer.keyId] : "",
      otherLot: missed.reason,
    },
    isolation: {
      nftSignatureIsNotFungible: crossed === false,
      fungibleSignatureIsNotNft: nftOnFungibleKeys === false,
    },
    receipt: receiptOf(collection, mint, minted),
  };
}

export { messageOf };
