import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { canonicalBody, conformanceOfficer, conformanceOfficer2, createOfficer, keyIdOf, messageOf, publicKeysOf, signToken, verifyToken, ML_DSA_CONTEXT_BYTES } from "./keys.mjs";
import { assertIdentity } from "./registry.mjs";

export const STANDARD = "qvitrn-token-1";
export const VERSION = 1;

const AMOUNT = /^(0|[1-9][0-9]{0,77})$/;

function addU(left, right) {
  return (BigInt(left) + BigInt(right)).toString();
}

function subU(left, right) {
  return (BigInt(left) - BigInt(right)).toString();
}

function ltU(left, right) {
  return BigInt(left) < BigInt(right);
}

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
  if (typeof commitment !== "string" || !/^[\x20-\x7e]{1,64}$/.test(commitment)) throw new Error("commitment");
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
    supply: "0",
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
  return state.balances[keyId] || "0";
}

function setBalance(balances, keyId, amount) {
  const next = { ...balances };
  if (amount === "0") delete next[keyId];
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
    if (!(approval.publicKeys?.ed25519 instanceof Uint8Array)) return "signer";
    let bound = "";
    try {
      bound = keyIdOf(approval.publicKeys.mlDsa, approval.publicKeys.ed25519);
    } catch {
      return "signer";
    }
    if (bound !== approval.keyId) return "signer";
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
  if (typeof intent.amount !== "string" || !AMOUNT.test(intent.amount) || intent.amount === "0") return fail("amount");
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
    next.supply = addU(state.supply, intent.amount);
    next.balances = setBalance(next.balances, state.treasury, addU(balanceOf(state, state.treasury), intent.amount));
  } else if (intent.intent === "transfer" || intent.intent === "burn") {
    if (ltU(balanceOf(state, from), intent.amount)) return fail("balance");
    if (intent.intent === "transfer" && intent.to_key_id === from) return fail("recipient");
    next.balances = setBalance(next.balances, from, subU(balanceOf(state, from), intent.amount));
    if (intent.intent === "transfer") {
      next.balances = setBalance(next.balances, intent.to_key_id, addU(balanceOf(next, intent.to_key_id), intent.amount));
      if (next.nonces[intent.to_key_id] === undefined) next.nonces[intent.to_key_id] = 0;
    } else {
      next.supply = subU(next.supply, intent.amount);
    }
  } else if (intent.intent === "approve") {
    const book = { ...(next.allowances[from] || {}) };
    book[intent.to_key_id] = intent.amount;
    next.allowances = { ...next.allowances, [from]: book };
  } else if (intent.intent === "draw") {
    const allowedAmount = state.allowances[from]?.[spender] || "0";
    if (ltU(allowedAmount, intent.amount)) return fail("allowance");
    if (ltU(balanceOf(state, from), intent.amount)) return fail("balance");
    next.balances = setBalance(next.balances, from, subU(balanceOf(state, from), intent.amount));
    next.balances = setBalance(next.balances, intent.to_key_id, addU(balanceOf(next, intent.to_key_id), intent.amount));
    const book = { ...(state.allowances[from] || {}) };
    const left = subU(allowedAmount, intent.amount);
    if (left === "0") delete book[spender];
    else book[spender] = left;
    const books = { ...state.allowances };
    if (Object.keys(book).length === 0) delete books[from];
    else books[from] = book;
    next.allowances = books;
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
    amount: "1",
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
  const foreign = applyAsset(asset, move, [{
    keyId: officer.keyId,
    signatures,
    publicKeys: { mlDsa: publicKeys.mlDsa, ed25519: new Uint8Array(32) },
  }], now);
  return {
    requiresBoth: ["ML-DSA-65", "Ed25519"],
    bothAccepted: both.ok === true && both.state?.supply === "1" && both.state.balances[asset.treasury] === "1",
    mlDsaOnlyAccepted: mlOnly.ok === true || mlFlip.ok === true,
    ed25519OnlyAccepted: edOnly.ok === true || edFlip.ok === true,
    foreignEd25519Accepted: foreign.ok === true,
    foreignEd25519Reason: foreign.reason,
    mlDsaOnlyReason: mlOnly.reason,
    ed25519OnlyReason: edOnly.reason,
    supplyAfterBoth: both.ok ? both.state.supply : "0",
  };
}

/**
 * Public conformance vector. Seeds are labels, not wallets.
 * A second implementation rebuilds the opening hash and checks these bytes
 * without trusting bothAccepted.
 */
export function conformanceVector() {
  const officer = conformanceOfficer();
  const second = conformanceOfficer2();
  const now = 1_764_540_000;
  const asset = openAsset({
    chainId: "midnight:preview",
    contract: "conformance",
    assetId: "QV-VECTOR",
    name: "Conformance",
    ticker: "QVEC",
    decimals: 0,
    officerKeyIds: [officer.keyId],
    threshold: 1,
    commitment: "00",
  });
  const opening = {
    standard: asset.standard,
    version: asset.version,
    kind: asset.kind,
    chainId: asset.chainId,
    contract: asset.contract,
    assetId: asset.assetId,
    name: asset.name,
    ticker: asset.ticker,
    decimals: asset.decimals,
    commitment: asset.commitment,
    treasury: asset.treasury,
    threshold: asset.threshold,
    officers: asset.officers,
    supply: asset.supply,
    balances: asset.balances,
    nonces: asset.nonces,
    allowances: asset.allowances,
  };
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
    amount: "1",
  };
  const signatures = signToken(intent, officer);
  const publicKeys = publicKeysOf(officer);
  const row = (who, signed, keys = publicKeysOf(who)) => ({
    keyId: who.keyId,
    signatures: signed,
    publicKeys: keys,
  });
  const approval = (next) => [row(officer, next)];
  const both = applyAsset(asset, intent, approval(signatures), now);
  const mlOnly = applyAsset(asset, intent, approval({ mlDsa: signatures.mlDsa, ed25519: new Uint8Array(64) }), now);
  const edOnly = applyAsset(asset, intent, approval({ mlDsa: new Uint8Array(3309), ed25519: signatures.ed25519 }), now);
  const missing = { ...intent, intent: "transfer" };
  delete missing.to_key_id;
  const foreignKeys = { mlDsa: publicKeys.mlDsa, ed25519: new Uint8Array(32) };
  const nonceIntent = { ...intent, nonce: 1 };
  const nonceSig = signToken(nonceIntent, officer);
  const desk = openAsset({
    chainId: "midnight:preview",
    contract: "conformance",
    assetId: "QV-DESK",
    name: "Desk",
    ticker: "QDESK",
    decimals: 18,
    officerKeyIds: [officer.keyId, second.keyId],
    threshold: 2,
    commitment: "00",
  });
  const wide = {
    standard: STANDARD,
    version: VERSION,
    intent: "issue",
    chain_id: desk.chainId,
    contract: desk.contract,
    asset_id: desk.assetId,
    nonce: 0,
    created_at: now,
    expires_at: now + 3600,
    previous_state_hash: desk.stateHash,
    from_key_id: desk.treasury,
    amount: "1000000000000000000",
  };
  const wideA = signToken(wide, officer);
  const wideB = signToken(wide, second);
  const deskBoth = applyAsset(desk, wide, [row(officer, wideA), row(second, wideB)], now);
  const deskOne = applyAsset(desk, wide, [row(officer, wideA)], now);
  const deskBad = applyAsset(desk, wide, [
    row(officer, { mlDsa: wideA.mlDsa, ed25519: new Uint8Array(64) }),
    row(second, wideB),
  ], now);
  const issued = both.state;
  const transfer = {
    ...intent,
    intent: "transfer",
    nonce: issued.nonces[issued.treasury],
    previous_state_hash: issued.stateHash,
    to_key_id: second.keyId,
    amount: "1",
  };
  const transferSig = signToken(transfer, officer);
  const transferred = applyAsset(issued, transfer, [row(officer, transferSig)], now);
  const held = transferred.state;
  const approve = {
    ...intent,
    intent: "approve",
    chain_id: held.chainId,
    contract: held.contract,
    asset_id: held.assetId,
    nonce: held.nonces[second.keyId],
    previous_state_hash: held.stateHash,
    from_key_id: second.keyId,
    to_key_id: officer.keyId,
    amount: "1",
  };
  const approveSig = signToken(approve, second);
  const approved = applyAsset(held, approve, [row(second, approveSig)], now);
  const draw = {
    ...approve,
    intent: "draw",
    nonce: approved.state.nonces[officer.keyId] || 0,
    previous_state_hash: approved.state.stateHash,
    from_key_id: second.keyId,
    spender_key_id: officer.keyId,
    to_key_id: officer.keyId,
    amount: "1",
  };
  const drawSig = signToken(draw, officer);
  const drawn = applyAsset(approved.state, draw, [row(officer, drawSig)], now);
  const burnFrom = transferred.state;
  const burn = {
    ...transfer,
    intent: "burn",
    nonce: burnFrom.nonces[second.keyId],
    previous_state_hash: burnFrom.stateHash,
    from_key_id: second.keyId,
    amount: "1",
  };
  delete burn.to_key_id;
  const burnSig = signToken(burn, second);
  const burned = applyAsset(burnFrom, burn, [row(second, burnSig)], now);
  const ownerIntent = { ...intent, from_key_id: second.keyId };
  const ownerSig = signToken(ownerIntent, second);
  const balanceIntent = { ...intent, intent: "transfer", to_key_id: second.keyId };
  const balanceSig = signToken(balanceIntent, officer);
  const selfIntent = { ...transfer, to_key_id: asset.treasury };
  const selfSig = signToken(selfIntent, officer);
  const allowanceIntent = {
    ...intent,
    intent: "draw",
    nonce: issued.nonces[second.keyId] || 0,
    previous_state_hash: issued.stateHash,
    from_key_id: issued.treasury,
    to_key_id: second.keyId,
    spender_key_id: second.keyId,
    amount: "1",
  };
  const allowanceSig = signToken(allowanceIntent, second);
  const selfApprove = {
    ...intent,
    intent: "approve",
    nonce: issued.nonces[issued.treasury],
    previous_state_hash: issued.stateHash,
    from_key_id: issued.treasury,
    to_key_id: issued.treasury,
    amount: "1",
  };
  const selfApproveSig = signToken(selfApprove, officer);
  const selfApproved = applyAsset(issued, selfApprove, [row(officer, selfApproveSig)], now);
  const spendSelf = {
    ...selfApprove,
    intent: "draw",
    nonce: selfApproved.state.nonces[issued.treasury],
    previous_state_hash: selfApproved.state.stateHash,
    spender_key_id: issued.treasury,
    to_key_id: second.keyId,
    amount: "1",
  };
  const spendSelfSig = signToken(spendSelf, officer);
  const outsiderSig = signToken(intent, second);
  const hexKeys = (keys) => ({ mlDsa: bytesToHex(keys.mlDsa), ed25519: bytesToHex(keys.ed25519) });
  const hexSigs = (sigs) => ({ mlDsa: bytesToHex(sigs.mlDsa), ed25519: bytesToHex(sigs.ed25519) });
  const hexApproval = (approval) => ({
    keyId: approval.keyId,
    publicKeys: hexKeys(approval.publicKeys),
    signatures: hexSigs(approval.signatures),
  });
  const stripHash = (state) => {
    const { stateHash, ...rest } = state;
    return rest;
  };
  const reject = (name, state, body, approvals, clock = now) => ({
    id: name,
    reason: applyAsset(state, body, approvals, clock).reason,
    now: clock,
    state: stripHash(state),
    intent: body,
    approvals: approvals.map(hexApproval),
  });
  const repeatedBad = {
    ...intent,
  };
  const repeatedBadSig = { mlDsa: signatures.mlDsa, ed25519: new Uint8Array(64) };
  const rejections = [
    reject("standard", asset, { ...intent, version: 2 }, []),
    reject("intent", asset, { ...intent, intent: "mint" }, []),
    reject("field", asset, missing, []),
    reject("amount-number", asset, { ...intent, amount: 1 }, []),
    reject("amount-zero", asset, { ...intent, amount: "0" }, []),
    reject("amount-leading-zero", asset, { ...intent, amount: "01" }, []),
    reject("amount-79-digits", asset, { ...intent, amount: `1${"0".repeat(78)}` }, []),
    reject("nonce-negative", asset, { ...intent, nonce: -1 }, []),
    reject("expired", asset, intent, [], now + 3601),
    reject("binding", asset, { ...intent, chain_id: "other" }, []),
    reject("state", asset, { ...intent, previous_state_hash: "00" }, []),
    reject("nonce-current", asset, nonceIntent, [row(officer, nonceSig)]),
    reject("signer", asset, intent, [row(officer, signatures, foreignKeys)]),
    reject("officer", asset, intent, [row(second, outsiderSig)]),
    reject("duplicate", asset, intent, [row(officer, signatures), row(officer, signatures)]),
    reject("duplicate-bad-second", asset, repeatedBad, [row(officer, signatures), row(officer, repeatedBadSig)]),
    reject("threshold", asset, intent, []),
    reject("hybrid_signature", asset, intent, approval({ mlDsa: signatures.mlDsa, ed25519: new Uint8Array(64) })),
    reject("owner", asset, ownerIntent, [row(second, ownerSig)]),
    reject("balance", asset, balanceIntent, [row(officer, balanceSig)]),
    reject("recipient", issued, selfIntent, [row(officer, selfSig)]),
    reject("allowance", issued, allowanceIntent, [row(second, allowanceSig)]),
    reject("spender", selfApproved.state, spendSelf, [row(officer, spendSelfSig)]),
  ];
  const caseOf = (state, body, approvals, applied) => ({
    ok: applied.ok === true,
    reason: applied.reason || "",
    now,
    state: stripHash(state),
    intent: body,
    approvals: approvals.map(hexApproval),
    stateHashAfter: applied.ok ? applied.state.stateHash : "",
  });
  return {
    standard: STANDARD,
    version: VERSION,
    domain: "QVITRN-TOKEN-1\\0",
    canonicalProfile: "RFC8785",
    mlDsaContext: "qvitrn-token-1",
    mlDsaContextBytes: ML_DSA_CONTEXT_BYTES,
    ed25519Context: "",
    ed25519Rule: "RFC 8032. A non-canonical S, or a non-canonical public key, does not verify. ZIP-215 acceptance is not this standard.",
    amount: "canonical decimal string, 1 to 78 digits, no leading zero",
    keyIdRule: "qvitrn:key: + hex SHA-256(UTF-8 qvitrn/key@1 || 0x00 || mlDsaPublicKey || ed25519PublicKey)",
    commitment: "issuer label, 1 to 64 visible ASCII characters, not a 12-word phrase. Not a key and not a signature. This vector uses 00.",
    seeds: {
      mlDsa65: "SHA-256(UTF-8 qvitrn-token-1/conformance-pq)",
      ed25519: "SHA-256(UTF-8 qvitrn-token-1/conformance-ed25519)",
      mlDsa65Officer2: "SHA-256(UTF-8 qvitrn-token-1/conformance-pq-2)",
      ed25519Officer2: "SHA-256(UTF-8 qvitrn-token-1/conformance-ed25519-2)",
    },
    opening,
    openingCanonical: canonicalBody(opening),
    openingStateHash: asset.stateHash,
    keyId: officer.keyId,
    deskId: asset.treasury,
    intent,
    canonical: canonicalBody(intent),
    messageHex: bytesToHex(messageOf(intent)),
    publicKeys: hexKeys(publicKeys),
    signatures: hexSigs(signatures),
    bothAccepted: both.ok === true && both.state.supply === "1" && both.state.balances[asset.treasury] === "1",
    supplyAfterBoth: both.ok ? both.state.supply : "0",
    stateHashAfterBoth: both.ok ? both.state.stateHash : "",
    mlDsaOnlyAccepted: mlOnly.ok === true,
    ed25519OnlyAccepted: edOnly.ok === true,
    mlDsaOnlyReason: mlOnly.reason,
    ed25519OnlyReason: edOnly.reason,
    missingFieldReason: applyAsset(asset, missing, [], now).reason,
    foreignEd25519Reason: applyAsset(asset, intent, [row(officer, signatures, foreignKeys)], now).reason,
    chainVerifiesMlDsa65: false,
    effectOrder: {
      issue: ["owner"],
      transfer: ["balance", "recipient"],
      burn: ["balance"],
      approve: [],
      draw: ["spender", "allowance", "balance"],
    },
    desk: {
      threshold: 2,
      decimals: 18,
      name: "Desk",
      ticker: "QDESK",
      assetId: "QV-DESK",
      opening: stripHash(desk),
      openingCanonical: canonicalBody(stripHash(desk)),
      openingStateHash: desk.stateHash,
      intent: wide,
      amount: wide.amount,
      oneOfficerReason: deskOne.reason,
      badSignatureReason: deskBad.reason,
      bothAccepted: deskBoth.ok === true && deskBoth.state.supply === wide.amount,
      officer2KeyId: second.keyId,
      officer2PublicKeys: hexKeys(publicKeysOf(second)),
      approvals: [hexApproval(row(officer, wideA)), hexApproval(row(second, wideB))],
      signatures: { officer: hexSigs(wideA), officer2: hexSigs(wideB) },
    },
    intents: {
      transfer: caseOf(issued, transfer, [row(officer, transferSig)], transferred),
      approve: caseOf(held, approve, [row(second, approveSig)], approved),
      draw: caseOf(approved.state, draw, [row(officer, drawSig)], drawn),
      burn: caseOf(burnFrom, burn, [row(second, burnSig)], burned),
    },
    rejections,
  };
}
