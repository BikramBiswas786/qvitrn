import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { canonicalBody, conformanceOfficer, createOfficer, keyIdOf, messageOf, publicKeysOf, signToken, verifyToken } from "./keys.mjs";
import { assertIdentity } from "./registry.mjs";

export const STANDARD = "qvitrn-token-1";
export const VERSION = 1;

const INTENTS = new Set(["issue", "transfer", "approve", "draw", "burn"]);

export function deskId(officerKeyIds, threshold) {
  const officers = [...officerKeyIds].sort();
  const body = canonicalBody({ standard: STANDARD, threshold, officers });
  return `qvitrn:desk:${bytesToHex(sha256(new TextEncoder().encode(body)))}`;
}

function hashState(state) {
  const body = canonicalBody({
    standard: state.standard,
    version: state.version,
    kind: state.kind,
    chainId: state.chainId,
    contract: state.contract,
    assetId: state.assetId,
    name: state.name,
    ticker: state.ticker,
    decimals: state.decimals,
    commitment: state.commitment,
    treasury: state.treasury,
    threshold: state.threshold,
    officers: state.officers,
    supply: state.supply,
    balances: state.balances,
    nonces: state.nonces,
    allowances: state.allowances,
  });
  return bytesToHex(sha256(new TextEncoder().encode(body)));
}

function rejectPhrase(value) {
  if (typeof value === "string" && value.trim().split(/\s+/).filter(Boolean).length >= 12) {
    throw new Error("A word phrase is not an asset id or an owner");
  }
}

export function openAsset({ chainId, contract, assetId, name, ticker, decimals, officerKeyIds, threshold = 2, commitment = "00" }) {
  rejectPhrase(assetId);
  rejectPhrase(commitment);
  assertIdentity({ name, ticker, decimals });
  if (!Array.isArray(officerKeyIds) || officerKeyIds.length < threshold || threshold < 1) throw new Error("threshold");
  const officers = [...officerKeyIds].sort();
  if (new Set(officers).size !== officers.length) throw new Error("duplicate officer");
  const treasury = deskId(officers, threshold);
  const state = {
    standard: STANDARD,
    version: VERSION,
    kind: "balance",
    chainId,
    contract,
    assetId,
    name,
    ticker,
    decimals,
    commitment,
    treasury,
    threshold,
    officers,
    supply: 0,
    balances: {},
    nonces: { [treasury]: 0 },
    allowances: {},
  };
  return { ...state, stateHash: hashState(state) };
}

function hasText(value) {
  return typeof value === "string" && value.length > 0;
}

function missingField(intent) {
  const keys = ["chain_id", "contract", "asset_id", "previous_state_hash", "from_key_id"];
  if (intent.intent === "transfer" || intent.intent === "approve" || intent.intent === "draw") keys.push("to_key_id");
  if (intent.intent === "draw") keys.push("spender_key_id");
  return keys.some((key) => !hasText(intent[key]));
}

function fail(reason) {
  return { ok: false, reason, state: null };
}

function balanceOf(state, keyId) {
  return state.balances[keyId] || 0;
}

function setBalance(balances, keyId, amount) {
  const next = { ...balances };
  if (amount === 0) delete next[keyId];
  else next[keyId] = amount;
  return next;
}

function bump(nonces, keyId) {
  return { ...nonces, [keyId]: (nonces[keyId] || 0) + 1 };
}

function authorized(intent, approvals, allowed, need) {
  if (!Array.isArray(approvals)) return "threshold";
  const used = new Set();
  for (const approval of approvals) {
    if (!(approval.publicKeys?.mlDsa instanceof Uint8Array)) return "signer";
    if (!allowed.includes(approval.keyId) || used.has(approval.keyId)) return used.has(approval.keyId) ? "duplicate" : "officer";
    if (keyIdOf(approval.publicKeys.mlDsa) !== approval.keyId) return "signer";
    if (!verifyToken(intent, approval.signatures, approval.publicKeys)) return "hybrid_signature";
    used.add(approval.keyId);
  }
  if (used.size < need) return "threshold";
  return "";
}

/**
 * Apply one balance intent.
 * The treasury desk spends only when `threshold` officers each sign ML-DSA-65 and Ed25519.
 * A bearer who holds a balance spends with that one hybrid key.
 * One officer cannot move the treasury.
 */
export function applyAsset(state, intent, approvals, now) {
  if (!intent || intent.standard !== STANDARD || intent.version !== VERSION) return fail("standard");
  if (!INTENTS.has(intent.intent)) return fail("intent");
  if (missingField(intent)) return fail("field");
  if (!Number.isSafeInteger(intent.amount) || intent.amount < 1) return fail("amount");
  if (!Number.isSafeInteger(intent.nonce) || intent.nonce < 0) return fail("nonce");
  if (!Number.isSafeInteger(intent.created_at) || !Number.isSafeInteger(intent.expires_at) || !Number.isSafeInteger(now)) return fail("expired");
  if (now > intent.expires_at || intent.created_at > intent.expires_at) return fail("expired");
  if (intent.chain_id !== state.chainId || intent.contract !== state.contract || intent.asset_id !== state.assetId) return fail("binding");
  if (intent.previous_state_hash !== state.stateHash) return fail("state");
  const from = intent.from_key_id;
  const spender = intent.intent === "draw" ? intent.spender_key_id : from;
  if (!spender) return fail("spender");
  if ((state.nonces[spender] || 0) !== intent.nonce) return fail("nonce");

  const desk = spender === state.treasury;
  const allowed = desk ? state.officers : [spender];
  const need = desk ? state.threshold : 1;
  const auth = authorized(intent, approvals, allowed, need);
  if (auth) return fail(auth);
  if (intent.intent === "draw" && spender === from) return fail("spender");

  const next = {
    ...state,
    balances: { ...state.balances },
    nonces: bump(state.nonces, spender),
    allowances: { ...state.allowances },
  };

  if (intent.intent === "issue") {
    if (!desk) return fail("owner");
    next.supply += intent.amount;
    next.balances = setBalance(next.balances, state.treasury, balanceOf(state, state.treasury) + intent.amount);
  } else if (intent.intent === "transfer" || intent.intent === "burn") {
    if (balanceOf(state, from) < intent.amount) return fail("balance");
    if (intent.intent === "transfer" && intent.to_key_id === from) return fail("recipient");
    next.balances = setBalance(next.balances, from, balanceOf(state, from) - intent.amount);
    if (intent.intent === "transfer") {
      next.balances = setBalance(next.balances, intent.to_key_id, balanceOf(next, intent.to_key_id) + intent.amount);
      if (next.nonces[intent.to_key_id] === undefined) next.nonces[intent.to_key_id] = 0;
    } else {
      next.supply -= intent.amount;
    }
  } else if (intent.intent === "approve") {
    const book = { ...(next.allowances[from] || {}) };
    book[intent.to_key_id] = intent.amount;
    next.allowances = { ...next.allowances, [from]: book };
  } else if (intent.intent === "draw") {
    const allowedAmount = state.allowances[from]?.[spender] || 0;
    if (allowedAmount < intent.amount || balanceOf(state, from) < intent.amount) return fail("allowance");
    next.balances = setBalance(next.balances, from, balanceOf(state, from) - intent.amount);
    next.balances = setBalance(next.balances, intent.to_key_id, balanceOf(next, intent.to_key_id) + intent.amount);
    const book = { ...(state.allowances[from] || {}) };
    const left = allowedAmount - intent.amount;
    if (left === 0) delete book[spender];
    else book[spender] = left;
    next.allowances = { ...state.allowances, [from]: book };
    if (next.nonces[intent.to_key_id] === undefined) next.nonces[intent.to_key_id] = 0;
  } else {
    return fail("intent");
  }

  next.stateHash = hashState(next);
  return { ok: true, reason: "", state: next };
}

/** Replay a receipt from the opening state. Uses each intent's created_at as the clock. */
export function auditAsset(genesis, events) {
  let state = genesis;
  for (const event of events) {
    const applied = applyAsset(state, event.intent, event.approvals, event.intent.created_at);
    if (!applied.ok) return applied;
    state = applied.state;
  }
  return { ok: true, reason: "", state };
}

export function publicAsset(state) {
  return {
    standard: state.standard,
    assetId: state.assetId,
    name: state.name,
    ticker: state.ticker,
    decimals: state.decimals,
    commitment: state.commitment,
    treasury: state.treasury,
    supply: state.supply,
    balances: state.balances,
    stateHash: state.stateHash,
  };
}

/**
 * A balance moves only when the same intent verifies under ML-DSA-65 and Ed25519.
 * A correct-length signature for only one of those algorithms is refused.
 * Compact does not run this check. The library does, before any balance changes.
 */
export function hybridBalanceGate() {
  const officer = createOfficer();
  const asset = openAsset({
    chainId: "midnight:preview",
    contract: "qvitrn-hybrid-gate",
    assetId: "QV-HYBRID",
    name: "Hybrid Gate",
    ticker: "HYBRID",
    decimals: 0,
    officerKeyIds: [officer.keyId],
    threshold: 1,
  });
  const now = 1_764_540_000;
  const move = {
    standard: STANDARD,
    version: VERSION,
    intent: "issue",
    chain_id: asset.chainId,
    contract: asset.contract,
    asset_id: asset.assetId,
    nonce: 0,
    expires_at: now + 3600,
    created_at: now,
    previous_state_hash: asset.stateHash,
    from_key_id: asset.treasury,
    to_key_id: asset.treasury,
    amount: 1,
  };
  const signatures = signToken(move, officer);
  const publicKeys = publicKeysOf(officer);
  const decide = (next) => applyAsset(asset, move, [{
    keyId: officer.keyId,
    signatures: next,
    publicKeys,
  }], now);
  const both = decide(signatures);
  const brokenEd = new Uint8Array(signatures.ed25519);
  brokenEd[63] ^= 1;
  const mlOnly = decide({ mlDsa: signatures.mlDsa, ed25519: new Uint8Array(64) });
  const mlFlip = decide({ mlDsa: signatures.mlDsa, ed25519: brokenEd });
  const brokenMl = new Uint8Array(signatures.mlDsa);
  brokenMl[0] ^= 1;
  const edOnly = decide({ mlDsa: new Uint8Array(3309), ed25519: signatures.ed25519 });
  const edFlip = decide({ mlDsa: brokenMl, ed25519: signatures.ed25519 });
  return {
    requiresBoth: ["ML-DSA-65", "Ed25519"],
    bothAccepted: both.ok === true && both.state?.supply === 1 && both.state.balances[asset.treasury] === 1,
    mlDsaOnlyAccepted: mlOnly.ok === true || mlFlip.ok === true,
    ed25519OnlyAccepted: edOnly.ok === true || edFlip.ok === true,
    mlDsaOnlyReason: mlOnly.reason,
    ed25519OnlyReason: edOnly.reason,
    supplyAfterBoth: both.ok ? both.state.supply : 0,
  };
}

/**
 * Public conformance vector. Seeds are labels, not wallets.
 * A second implementation checks these bytes without this module's verdict.
 */
export function conformanceVector() {
  const officer = conformanceOfficer();
  const asset = openAsset({
    chainId: "midnight:preview",
    contract: "conformance",
    assetId: "QV-VECTOR",
    name: "Conformance",
    ticker: "QVEC",
    decimals: 0,
    officerKeyIds: [officer.keyId],
    threshold: 1,
  });
  const now = 1_764_540_000;
  const intent = {
    standard: STANDARD,
    version: VERSION,
    intent: "issue",
    chain_id: asset.chainId,
    contract: asset.contract,
    asset_id: asset.assetId,
    nonce: 0,
    created_at: now,
    expires_at: now + 3600,
    previous_state_hash: asset.stateHash,
    from_key_id: asset.treasury,
    amount: 1,
  };
  const signatures = signToken(intent, officer);
  const publicKeys = publicKeysOf(officer);
  const approval = (next) => [{ keyId: officer.keyId, signatures: next, publicKeys }];
  const both = applyAsset(asset, intent, approval(signatures), now);
  const mlOnly = applyAsset(asset, intent, approval({ mlDsa: signatures.mlDsa, ed25519: new Uint8Array(64) }), now);
  const edOnly = applyAsset(asset, intent, approval({ mlDsa: new Uint8Array(3309), ed25519: signatures.ed25519 }), now);
  const missing = { ...intent, intent: "transfer" };
  delete missing.to_key_id;
  const field = applyAsset(asset, missing, [], now);
  return {
    standard: STANDARD,
    version: VERSION,
    domain: "QVITRN-TOKEN-1\\0",
    mlDsaContext: "qvitrn-token-1",
    ed25519Context: "",
    seeds: {
      mlDsa65: "SHA-256(UTF-8 qvitrn-token-1/conformance-pq)",
      ed25519: "SHA-256(UTF-8 qvitrn-token-1/conformance-ed25519)",
    },
    keyId: officer.keyId,
    deskId: asset.treasury,
    openingStateHash: asset.stateHash,
    intent,
    canonical: canonicalBody(intent),
    messageHex: bytesToHex(messageOf(intent)),
    publicKeys: {
      mlDsa: bytesToHex(publicKeys.mlDsa),
      ed25519: bytesToHex(publicKeys.ed25519),
    },
    signatures: {
      mlDsa: bytesToHex(signatures.mlDsa),
      ed25519: bytesToHex(signatures.ed25519),
    },
    bothAccepted: both.ok === true && both.state.supply === 1 && both.state.balances[asset.treasury] === 1,
    supplyAfterBoth: both.ok ? both.state.supply : 0,
    stateHashAfterBoth: both.ok ? both.state.stateHash : "",
    mlDsaOnlyAccepted: mlOnly.ok === true,
    ed25519OnlyAccepted: edOnly.ok === true,
    mlDsaOnlyReason: mlOnly.reason,
    ed25519OnlyReason: edOnly.reason,
    missingFieldReason: field.reason,
    chainVerifiesMlDsa65: false,
  };
}
