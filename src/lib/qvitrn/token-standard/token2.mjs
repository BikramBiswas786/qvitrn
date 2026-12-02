import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { canonicalBody } from "./keys.mjs";

const STANDARD = "qvitrn-token-2";
const CONTEXT = new TextEncoder().encode("qvitrn-token-2");
const DOMAIN = new TextEncoder().encode("QVITRN-TOKEN-2\0");
const CLASSES = new Set(["fungible", "nft", "sft", "data"]);

export const TOKEN2 = {
  standard: STANDARD,
  pq: "ml-dsa-65",
  classic: "ed25519",
  library: "@noble/post-quantum",
  assetClasses: ["fungible", "nft", "sft", "data"],
  pretzel: "not-linked",
  compactVerifiesMlDsa65: false,
  mainnet: false,
};

/** The sentence that matches the code. It does not say first, ready, or mainnet. */
export function publicStatement() {
  return [
    "qvitrn-token-2 accepts a fungible transfer, an NFT transfer, a semi-fungible transfer, and a data-record update",
    "only when ML-DSA-65 and Ed25519 both verify the same intent.",
    "The ML-DSA-65 check is the application library @noble/post-quantum.",
    "Compact does not run that check.",
    "Pretzel is not linked.",
    "This is not mainnet.",
  ].join(" ");
}

function fail(reason) {
  return { ok: false, reason, state: null };
}

export function token2Key(label) {
  const pq = ml_dsa65.keygen(sha256(new TextEncoder().encode(`${label}/pq`)));
  const secretKey = sha256(new TextEncoder().encode(`${label}/ed25519`));
  const publicKey = ed25519.getPublicKey(secretKey);
  const tag = new TextEncoder().encode("qvitrn/key@2\0");
  const body = new Uint8Array(tag.length + pq.publicKey.length + publicKey.length);
  body.set(tag, 0);
  body.set(pq.publicKey, tag.length);
  body.set(publicKey, tag.length + pq.publicKey.length);
  return {
    keyId: `qvitrn:key:${bytesToHex(sha256(body))}`,
    pq: { publicKey: pq.publicKey, secretKey: pq.secretKey },
    classic: { publicKey, secretKey },
  };
}

function message(intent) {
  const body = new TextEncoder().encode(canonicalBody(intent));
  const out = new Uint8Array(DOMAIN.length + body.length);
  out.set(DOMAIN, 0);
  out.set(body, DOMAIN.length);
  return out;
}

export function signToken2(intent, key) {
  const bytes = message(intent);
  return {
    mlDsa: ml_dsa65.sign(bytes, key.pq.secretKey, { context: CONTEXT }),
    ed25519: ed25519.sign(bytes, key.classic.secretKey),
  };
}

export function verifyToken2(intent, signatures, key) {
  if (intent?.standard !== STANDARD) return "standard";
  if (!(signatures?.mlDsa instanceof Uint8Array) || signatures.mlDsa.length !== 3309) return "ml-dsa";
  if (!(signatures?.ed25519 instanceof Uint8Array) || signatures.ed25519.length !== 64) return "ed25519";
  const bytes = message(intent);
  let pq = false;
  try {
    pq = ml_dsa65.verify(signatures.mlDsa, bytes, key.pq.publicKey, { context: CONTEXT });
  } catch {
    return "ml-dsa";
  }
  if (!pq) return "ml-dsa";
  if (!ed25519.verify(signatures.ed25519, bytes, key.classic.publicKey)) return "ed25519";
  if (intent.from_key_id !== key.keyId && intent.signer !== key.keyId) return "signer";
  return "";
}

export function openToken2({ assetClass, assetId, name, admin }) {
  if (!CLASSES.has(assetClass)) throw new Error("class");
  return {
    standard: STANDARD,
    version: 1,
    assetClass,
    assetId,
    name,
    admin: admin.keyId,
    nonce: 0,
    supply: "0",
    balances: {},
    tokens: {},
    records: {},
  };
}

function move(state, intent, key, signatures) {
  if (intent.asset_class !== state.assetClass || intent.asset_id !== state.assetId) return fail("binding");
  if (intent.nonce !== state.nonce) return fail("nonce");
  const reason = verifyToken2(intent, signatures, key);
  if (reason) return fail(reason);
  const next = {
    ...state,
    nonce: state.nonce + 1,
    balances: { ...state.balances },
    tokens: { ...state.tokens },
    records: { ...state.records },
  };
  if (state.assetClass === "fungible" || state.assetClass === "sft") {
    const lot = state.assetClass === "sft" ? intent.token_id : "";
    const from = lot ? `${intent.from_key_id}/${lot}` : intent.from_key_id;
    const to = lot ? `${intent.to_key_id}/${lot}` : intent.to_key_id;
    const amount = BigInt(intent.amount);
    if (intent.intent === "issue") {
      if (key.keyId !== state.admin) return fail("owner");
      next.supply = (BigInt(state.supply) + amount).toString();
      next.balances[from] = (BigInt(next.balances[from] || "0") + amount).toString();
    } else if (intent.intent === "transfer") {
      if (BigInt(next.balances[from] || "0") < amount) return fail("balance");
      next.balances[from] = (BigInt(next.balances[from]) - amount).toString();
      next.balances[to] = (BigInt(next.balances[to] || "0") + amount).toString();
    } else {
      return fail("intent");
    }
  } else if (state.assetClass === "nft") {
    if (intent.intent === "mint") {
      if (key.keyId !== state.admin || next.tokens[intent.token_id]) return fail("token");
      next.tokens[intent.token_id] = { owner: intent.to_key_id, metadata: intent.metadata };
    } else if (intent.intent === "transfer") {
      const row = next.tokens[intent.token_id];
      if (!row || row.owner !== key.keyId) return fail("owner");
      next.tokens[intent.token_id] = { ...row, owner: intent.to_key_id };
    } else {
      return fail("intent");
    }
  } else if (intent.intent === "anchor") {
    if (Object.hasOwn(intent, "content")) return fail("content");
    next.records[intent.token_id] = { holder: intent.to_key_id, contentHash: intent.content_hash };
  } else if (intent.intent === "transfer") {
    const row = next.records[intent.token_id];
    if (!row || row.holder !== key.keyId) return fail("owner");
    next.records[intent.token_id] = { ...row, holder: intent.to_key_id };
  } else {
    return fail("intent");
  }
  return { ok: true, reason: "", state: next };
}

export function applyToken2(state, intent, key) {
  return move(state, intent, key, signToken2(intent, key));
}

export function token2Demo() {
  const bank = token2Key("qvitrn-token-2/bank");
  const artist = token2Key("qvitrn-token-2/artist");
  const buyer = token2Key("qvitrn-token-2/buyer");
  const lab = token2Key("qvitrn-token-2/lab");
  const credit = openToken2({ assetClass: "fungible", assetId: "QV2", name: "Credit", admin: bank });
  const issued = applyToken2(credit, {
    standard: STANDARD, version: 1, asset_class: "fungible", asset_id: "QV2", intent: "issue",
    nonce: 0, from_key_id: bank.keyId, to_key_id: bank.keyId, amount: "1000", signer: bank.keyId,
  }, bank);
  const paid = applyToken2(issued.state, {
    standard: STANDARD, version: 1, asset_class: "fungible", asset_id: "QV2", intent: "transfer",
    nonce: 1, from_key_id: bank.keyId, to_key_id: buyer.keyId, amount: "25", signer: bank.keyId,
  }, bank);
  const oneSig = signToken2({
    standard: STANDARD, version: 1, asset_class: "fungible", asset_id: "QV2", intent: "transfer",
    nonce: 2, from_key_id: bank.keyId, to_key_id: buyer.keyId, amount: "1", signer: bank.keyId,
  }, bank);
  const refused = move(paid.state, {
    standard: STANDARD, version: 1, asset_class: "fungible", asset_id: "QV2", intent: "transfer",
    nonce: 2, from_key_id: bank.keyId, to_key_id: buyer.keyId, amount: "1", signer: bank.keyId,
  }, bank, { mlDsa: oneSig.mlDsa, ed25519: new Uint8Array(64) });
  const work = openToken2({ assetClass: "nft", assetId: "QV2-WORK", name: "Work", admin: artist });
  const minted = applyToken2(work, {
    standard: STANDARD, version: 1, asset_class: "nft", asset_id: "QV2-WORK", intent: "mint",
    nonce: 0, from_key_id: artist.keyId, to_key_id: artist.keyId, token_id: "work-1",
    metadata: "ab".repeat(32), signer: artist.keyId,
  }, artist);
  const notebook = openToken2({ assetClass: "data", assetId: "QV2-LAB", name: "Notebook", admin: lab });
  const anchored = applyToken2(notebook, {
    standard: STANDARD, version: 1, asset_class: "data", asset_id: "QV2-LAB", intent: "anchor",
    nonce: 0, from_key_id: lab.keyId, to_key_id: lab.keyId, token_id: "notebook-1",
    content_hash: "ef".repeat(32), signer: lab.keyId,
  }, lab);
  const leaked = applyToken2(notebook, {
    standard: STANDARD, version: 1, asset_class: "data", asset_id: "QV2-LAB", intent: "anchor",
    nonce: 0, from_key_id: lab.keyId, to_key_id: lab.keyId, token_id: "notebook-1",
    content_hash: "ef".repeat(32), content: "patient record", signer: lab.keyId,
  }, lab);
  const desk = token2Key("qvitrn-token-2/desk");
  const batch = openToken2({ assetClass: "sft", assetId: "QV2-BATCH", name: "Batch", admin: desk });
  const lot = applyToken2(batch, {
    standard: STANDARD, version: 1, asset_class: "sft", asset_id: "QV2-BATCH", intent: "issue",
    nonce: 0, from_key_id: desk.keyId, to_key_id: desk.keyId, token_id: "lot-7", amount: "40", signer: desk.keyId,
  }, desk);
  return {
    statement: publicStatement(),
    paid: paid.ok === true && paid.state.balances[buyer.keyId] === "25",
    oneSignature: refused.reason,
    minted: minted.ok === true && minted.state.tokens["work-1"].owner === artist.keyId,
    anchored: anchored.ok === true && anchored.state.records["notebook-1"].contentHash === "ef".repeat(32),
    content: leaked.reason,
    lot: lot.ok === true && lot.state.balances[`${desk.keyId}/lot-7`] === "40",
    pretzel: TOKEN2.pretzel,
    compactVerifiesMlDsa65: TOKEN2.compactVerifiesMlDsa65,
  };
}
