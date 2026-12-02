import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import {
  bindProfile,
  canonicalBody,
  conformanceOfficer,
  publicKeysOf,
  signProfile,
  signToken,
} from "./keys.mjs";
import { applyAsset, openAsset } from "./ledger.mjs";
import { applyData, applyNft, applySemi, openCollection, openData, openSemi, receiptOf } from "./assets.mjs";

const LABEL = new TextEncoder().encode("qvitrn-rev-v1\0");
const NOW = 1_700_000_000;
const PROFILES = new Set(["qvitrn-token-1", "qvitrn-nft-1", "qvitrn-sft-1", "qvitrn-data-1"]);

function fail(reason) {
  return { ok: false, reason, state: null };
}

/** SHA-256 commitment of a 32-byte REV. Compact hashes the same two fields with persistentHash. The digests differ. */
export function revCommit(secret) {
  if (!(secret instanceof Uint8Array) || secret.length !== 32) throw new Error("rev");
  const body = new Uint8Array(LABEL.length + secret.length);
  body.set(LABEL, 0);
  body.set(secret, LABEL.length);
  return bytesToHex(sha256(body));
}

export function openRev(profile, officer) {
  if (!PROFILES.has(profile)) throw new Error("profile");
  const bound = profile === "qvitrn-token-1" ? officer : bindProfile(officer, profile);
  const rev = sha256(new TextEncoder().encode(`qvitrn-rev-v1/${profile}/${bound.keyId}`));
  return { profile, rev, revCommit: revCommit(rev), officer: bound };
}

function revMessage(intent) {
  const domain = new TextEncoder().encode(`qvitrn-rev-v1/${intent.standard}\0`);
  const body = new TextEncoder().encode(canonicalBody(intent));
  const message = new Uint8Array(domain.length + body.length);
  message.set(domain, 0);
  message.set(body, domain.length);
  return message;
}

export function signRev(holder, intent) {
  if (holder.profile !== intent.standard) throw new Error("profile");
  return ed25519.sign(revMessage(intent), holder.officer.classic.secretKey);
}

export function checkRev(holder, intent, signature) {
  if (!holder || holder.profile !== intent?.standard) return "profile";
  if (intent.enforcement !== "rev-proof") return "enforcement";
  let commit = "";
  try {
    commit = revCommit(holder.rev);
  } catch {
    return "rev";
  }
  if (commit !== holder.revCommit) return "rev";
  if (!(signature instanceof Uint8Array) || signature.length !== 64) return "ed25519";
  if (!ed25519.verify(signature, revMessage(intent), holder.officer.classic.publicKey)) return "ed25519";
  return "";
}

function approvalsFor(holder, intent) {
  const signatures = holder.profile === "qvitrn-token-1"
    ? signToken(intent, holder.officer)
    : signProfile(intent, holder.officer, holder.profile);
  return [{ keyId: holder.officer.keyId, publicKeys: publicKeysOf(holder.officer), signatures }];
}

/** The old state machine still runs. REV is required in front of it, and it does not replace ML-DSA. */
export function applyWithRev(state, intent, holder, now) {
  const signature = signRev(holder, intent);
  const reason = checkRev(holder, intent, signature);
  if (reason) return fail(reason);
  const approvals = approvalsFor(holder, intent);
  if (state.standard === "qvitrn-token-1") return applyAsset(state, intent, approvals, now);
  if (state.standard === "qvitrn-nft-1") return applyNft(state, intent, approvals, now);
  if (state.standard === "qvitrn-sft-1") return applySemi(state, intent, approvals, now);
  if (state.standard === "qvitrn-data-1") return applyData(state, intent, approvals, now);
  return fail("standard");
}

export function revReceipt(state, intent, applied) {
  const receipt = receiptOf(state, intent, applied);
  return {
    ...receipt,
    enforcement: "rev-proof",
    rev: applied.ok ? "opened-by-application" : "refused",
    limitations: [
      ...receipt.limitations,
      "REV is a 32-byte preimage, not an ML-DSA signature",
      "This opening is SHA-256. Compact uses persistentHash of the same fields. The digests are not the same.",
    ],
  };
}

function base(profile, state, body) {
  return {
    standard: profile,
    version: 1,
    enforcement: "rev-proof",
    chain_id: state.chainId,
    contract: state.contract,
    asset_id: state.assetId,
    nonce: state.nonces[body.from_key_id] || 0,
    created_at: NOW,
    expires_at: NOW + 3600,
    previous_state_hash: state.stateHash,
    ...body,
  };
}

/**
 * One REV opening in front of the four existing profiles.
 * A bank issues a balance. An artist mints. A lab anchors a commitment. A batch is issued.
 * A fungible REV signature does not authorize the lab record.
 */
export function revFamily() {
  const bankOfficer = conformanceOfficer();
  const artistOfficer = conformanceOfficer();
  const labOfficer = conformanceOfficer();
  const batchOfficer = conformanceOfficer();
  const bank = openRev("qvitrn-token-1", bankOfficer);
  const artist = openRev("qvitrn-nft-1", artistOfficer);
  const lab = openRev("qvitrn-data-1", labOfficer);
  const batch = openRev("qvitrn-sft-1", batchOfficer);
  const chainId = "midnight:preview";
  const contract = "qvitrn-rev-family";
  const commit = "ab".repeat(32);

  const credit = openAsset({
    chainId, contract, assetId: "QV-REV", name: "REV Credit", ticker: "QREV", decimals: 6,
    officerKeyIds: [bank.officer.keyId], threshold: 1,
  });
  const issued = applyWithRev(credit, base("qvitrn-token-1", credit, {
    intent: "issue", from_key_id: credit.treasury, to_key_id: credit.treasury, amount: "1000000",
  }), bank, NOW);

  const collection = openCollection({
    chainId, contract, assetId: "QV-REV-WORK", name: "Work", commitment: commit, officerKeyIds: [artist.officer.keyId], threshold: 1,
  });
  const minted = applyWithRev(collection, base("qvitrn-nft-1", collection, {
    asset_class: "nft", intent: "mint", token_id: "work-1", from_key_id: collection.treasury,
    to_key_id: artist.officer.keyId, metadata: commit, rights: "cd".repeat(32),
  }), artist, NOW);

  const archive = openData({
    chainId, contract, assetId: "QV-REV-LAB", name: "Lab notebook", officerKeyIds: [lab.officer.keyId], threshold: 1,
  });
  const anchor = base("qvitrn-data-1", archive, {
    asset_class: "data", intent: "anchor", token_id: "notebook-1", from_key_id: archive.treasury,
    to_key_id: lab.officer.keyId, content_hash: "ef".repeat(32), hash_algorithm: "sha-256",
    byte_length: "4096", package: "qht-pack-1", encryption: "sealed-v1",
    locator_commitment: "12".repeat(32), access_policy: "34".repeat(32),
    recovery_policy: "56".repeat(32), rights: "cd".repeat(32),
  });
  const anchored = applyWithRev(archive, anchor, lab, NOW);
  const crossed = checkRev(bank, anchor, new Uint8Array(64));
  const broken = { ...lab, rev: sha256(new Uint8Array(32)) };
  const badRev = checkRev(broken, anchor, signRev(lab, anchor));

  const lots = openSemi({
    chainId, contract, assetId: "QV-REV-BATCH", name: "Batch", commitment: commit, officerKeyIds: [batch.officer.keyId], threshold: 1,
  });
  const lot = applyWithRev(lots, base("qvitrn-sft-1", lots, {
    asset_class: "sft", intent: "issue", token_id: "lot-7", amount: "100", from_key_id: lots.treasury,
  }), batch, NOW);

  return {
    fungible: issued.ok === true && issued.state.supply === "1000000",
    nft: minted.ok === true && minted.state.tokens["work-1"].owner === artist.officer.keyId,
    data: anchored.ok === true && anchored.state.records["notebook-1"].contentHash === "ef".repeat(32) && !("content" in anchored.state.records["notebook-1"]),
    semi: lot.ok === true && lot.state.supply["lot-7"] === "100",
    crossProfile: crossed,
    badRev,
    receipt: revReceipt(archive, anchor, anchored).rev,
  };
}
