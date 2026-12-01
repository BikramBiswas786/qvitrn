/**
 * User-side walkthrough of QHT-PQ-1.
 * Keys and plaintext stay in this process. The evidence file records outcomes only.
 *
 *   node src/lib/qht-pq/e2e-users.mjs
 */
import { pathToFileURL } from "node:url";
import { writeFileSync, mkdirSync } from "node:fs";
import { x25519 } from "@noble/curves/ed25519.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { generateHybridOwner, signHybrid, signHybridObject } from "./hybrid-sign.mjs";
import { bytesToHexString, signIntent } from "./protocol.mjs";
import { cancelRecovery, completeRecovery, emptyRecovery, proposeRecovery } from "./recovery.mjs";
import { STANDARD, applyHybrid, assertAdapter, hybridMint, phraseRejected, publicView } from "./standard.mjs";
import { openArtifact, sealArtifact } from "./vault.mjs";
import { previewWitness } from "./preview.mjs";

const CHAIN = "midnight:preview";
const CONTRACT = "671410eb82d1d8b5207972c0f8831dda380be6b61bb287d56ff93bd040d07006";
const NOW = 1_764_540_000;
const PHRASE = Array.from({ length: 32 }, (_, i) => `word${i}`).join(" ");

const evidence = [];

function pass(id, desk, check, detail) {
  evidence.push({ id, desk, check, ok: true, ...detail });
}

function fail(id, desk, check, detail) {
  evidence.push({ id, desk, check, ok: false, ...detail });
  const error = new Error(`${id} failed: ${check}`);
  error.evidence = evidence;
  throw error;
}

function expect(id, desk, check, ok, detail) {
  if (!ok) fail(id, desk, check, detail);
  pass(id, desk, check, detail);
}

function recipient() {
  const kem = ml_kem768.keygen();
  const secret = x25519.utils.randomSecretKey();
  return {
    kemPublic: kem.publicKey,
    kemSecret: kem.secretKey,
    x25519Public: x25519.getPublicKey(secret),
    x25519Secret: secret,
  };
}

function nextIntent(state, actor, fields) {
  return {
    protocol: STANDARD.id,
    version: STANDARD.version,
    chain_id: state.chainId,
    contract: state.contract,
    token_id: state.tokenId,
    from_key_id: actor.pq.keyId,
    to_key_id: actor.pq.keyId,
    nonce: state.nonce,
    expires_at: NOW + 600,
    created_at: NOW,
    previous_state_hash: state.stateHash,
    metadata_commitment: state.metadataCommitment,
    price: 0,
    ...fields,
  };
}

function transition(state, actor, fields, binding) {
  const intent = nextIntent(state, actor, fields);
  const signatures = signHybrid(intent, actor);
  return { intent, signatures, result: applyHybrid(state, intent, signatures, { mlDsa: actor.pq.publicKey, ed25519: actor.classic.publicKey }, NOW, binding) };
}

function short(id) {
  return String(id).slice(0, 20);
}

export function runUserCases() {
  evidence.length = 0;
  const binding = { chainId: CHAIN, contract: CONTRACT };
  assertAdapter({ ...binding, verifiesPqSignatures: false, ownerSource: "ml-dsa-65+ed25519", chainAccountIsOwner: false });

  const lab = generateHybridOwner();
  const partner = generateHybridOwner();
  const labReader = recipient();
  let thrown = false;
  try { phraseRejected(PHRASE); } catch { thrown = true; }
  expect("lab-01", "research lab", "phrase is not the owner", thrown, { standard: STANDARD.id });

  const assay = hybridMint({
    chainId: CHAIN,
    contract: CONTRACT,
    tokenId: "lab-assay-14",
    owner: lab,
    now: NOW,
    metadataCommitment: "c0ffee",
  });
  expect("lab-02", "research lab", "mint requires both signatures", assay.result.ok === true, {
    tokenId: "lab-assay-14",
    status: assay.result.state?.status,
    mlDsaSignatureBytes: assay.signatures.mlDsa.length,
    ed25519SignatureBytes: assay.signatures.ed25519.length,
    ownerKeyId: short(lab.pq.keyId),
  });
  const view = publicView({ ...assay.result.state, plaintext: new Uint8Array([1]), phrase: PHRASE, secretKey: lab.pq.secretKey });
  expect("lab-03", "research lab", "public view has no plaintext or phrase", !("plaintext" in view) && !("phrase" in view) && !("secretKey" in view), {
    publicFields: Object.keys(view),
  });
  const witness = previewWitness(lab.pq.publicKey);
  expect("lab-04", "research lab", "Preview witness is 32 bytes from the ML-DSA key", witness.witness.length === 32 && witness.contract === CONTRACT, {
    witnessPrefix: witness.witnessHex.slice(0, 16),
    chainVerifiesPq: false,
  });

  const sealed = sealArtifact({
    plaintext: new TextEncoder().encode("assay batch 14 — local only"),
    tokenId: "lab-assay-14",
    chainId: CHAIN,
    contract: CONTRACT,
    recipientKemPublic: labReader.kemPublic,
    recipientX25519Public: labReader.x25519Public,
  });
  const opened = openArtifact({
    pkg: sealed,
    recipientKemSecret: labReader.kemSecret,
    recipientX25519Secret: labReader.x25519Secret,
    recipientKemPublic: labReader.kemPublic,
    recipientX25519Public: labReader.x25519Public,
  });
  const stranger = recipient();
  let strangerOpened = true;
  try {
    openArtifact({
      pkg: sealed,
      recipientKemSecret: stranger.kemSecret,
      recipientX25519Secret: stranger.x25519Secret,
      recipientKemPublic: stranger.kemPublic,
      recipientX25519Public: stranger.x25519Public,
    });
  } catch {
    strangerOpened = false;
  }
  expect("lab-05", "research lab", "only the recipient opens the file", new TextDecoder().decode(opened).startsWith("assay batch 14") && strangerOpened === false, {
    profile: sealed.profile,
    chunkCount: sealed.chunkCount,
  });

  const bank = generateHybridOwner();
  const buyer = generateHybridOwner();
  const file = hybridMint({
    chainId: CHAIN,
    contract: CONTRACT,
    tokenId: "bank-file-7",
    owner: bank,
    now: NOW,
    metadataCommitment: "a1",
  });
  const listed = transition(file.result.state, bank, { intent: "list", price: 25_000 }, binding);
  expect("bank-01", "bank", "list sets a price", listed.result.ok === true && listed.result.state.status === "listed" && listed.result.state.price === 25_000, {
    tokenId: "bank-file-7",
    price: listed.result.state?.price,
  });
  const buyBody = nextIntent(listed.result.state, buyer, { intent: "buy", price: 25_000 });
  const buyerSig = signHybrid(buyBody, buyer);
  const sellerMl = signIntent(buyBody, bank.pq.secretKey);
  const sellerEd = signHybrid(buyBody, bank).ed25519;
  const submitted = {
    ...buyBody,
    seller_signature_hex: bytesToHexString(sellerMl),
    seller_public_key_hex: bytesToHexString(bank.pq.publicKey),
    seller_ed25519_hex: bytesToHex(sellerEd),
    seller_ed25519_public_hex: bytesToHex(bank.classic.publicKey),
  };
  const bought = applyHybrid(listed.result.state, submitted, buyerSig, { mlDsa: buyer.pq.publicKey, ed25519: buyer.classic.publicKey }, NOW, binding);
  expect("bank-02", "bank", "buyer and seller both sign the purchase", bought.ok === true && bought.state.ownerKeyId === buyer.pq.keyId && bought.state.status === "owned", {
    tokenId: "bank-file-7",
    newOwnerKeyId: short(buyer.pq.keyId),
    note: "State binds the ML-DSA key id. Seller Ed25519 is checked on the same intent. Preview does not collect this payment.",
  });
  const noSellerClassic = { ...submitted };
  delete noSellerClassic.seller_ed25519_hex;
  const refused = applyHybrid(listed.result.state, noSellerClassic, buyerSig, { mlDsa: buyer.pq.publicKey, ed25519: buyer.classic.publicKey }, NOW, binding);
  expect("bank-03", "bank", "purchase without the seller Ed25519 signature is refused", refused.ok === false && refused.reason === "seller_hybrid", {
    reason: refused.reason,
  });

  const journalist = generateHybridOwner();
  const editor = recipient();
  const story = hybridMint({
    chainId: CHAIN,
    contract: CONTRACT,
    tokenId: "newsroom-source-3",
    owner: journalist,
    now: NOW,
    metadataCommitment: "b2",
  });
  const source = sealArtifact({
    plaintext: new TextEncoder().encode("source note stays off the ledger"),
    tokenId: "newsroom-source-3",
    chainId: CHAIN,
    contract: CONTRACT,
    recipientKemPublic: editor.kemPublic,
    recipientX25519Public: editor.x25519Public,
  });
  const editorRead = openArtifact({
    pkg: source,
    recipientKemSecret: editor.kemSecret,
    recipientX25519Secret: editor.x25519Secret,
    recipientKemPublic: editor.kemPublic,
    recipientX25519Public: editor.x25519Public,
  });
  const storyView = publicView(story.result.state);
  expect("news-01", "newsroom", "source text is not in the token record", !JSON.stringify(storyView).includes("source note") && new TextDecoder().decode(editorRead).includes("source note"), {
    tokenId: "newsroom-source-3",
    status: storyView.status,
  });

  const program = generateHybridOwner();
  const successor = generateHybridOwner();
  const guardians = [generateHybridOwner(), generateHybridOwner(), generateHybridOwner()];
  const held = hybridMint({
    chainId: CHAIN,
    contract: CONTRACT,
    tokenId: "program-credential-9",
    owner: program,
    now: NOW,
    metadataCommitment: "d4",
  });
  let recovery = emptyRecovery({ tokenId: "program-credential-9", ownerKeyId: program.pq.keyId, guardians });
  const propose = { protocol: STANDARD.id, version: STANDARD.version, intent: "propose_recovery", token_id: "program-credential-9", new_owner_key_id: successor.pq.keyId };
  const one = [{ keyId: guardians[0].pq.keyId, signatures: signHybridObject(propose, guardians[0]) }];
  const alone = proposeRecovery(recovery, propose, one, guardians, NOW);
  expect("gov-01", "government program", "one guardian cannot rotate the owner", alone.ok === false && alone.reason === "quorum", { reason: alone.reason });
  const two = [...one, { keyId: guardians[1].pq.keyId, signatures: signHybridObject(propose, guardians[1]) }];
  const pending = proposeRecovery(recovery, propose, two, guardians, NOW, 86_400);
  expect("gov-02", "government program", "two guardians start a timelock", pending.ok === true && pending.record.pending.executeAfter === NOW + 86_400, {
    executeAfter: pending.record.pending?.executeAfter,
  });
  const cancel = { protocol: STANDARD.id, version: STANDARD.version, intent: "cancel_recovery", token_id: "program-credential-9", from_key_id: program.pq.keyId };
  const cancelled = cancelRecovery(pending.record, cancel, signHybridObject(cancel, program), program, NOW + 10);
  expect("gov-03", "government program", "the current owner can cancel during the timelock", cancelled.ok === true && cancelled.record.ownerKeyId === program.pq.keyId, {
    status: cancelled.record.status,
  });
  const again = proposeRecovery(cancelled.record, propose, two, guardians, NOW, 86_400);
  const tooSoon = completeRecovery(again.record, { ...propose, intent: "complete_recovery" }, [
    { keyId: guardians[0].pq.keyId, signatures: signHybridObject({ ...propose, intent: "complete_recovery" }, guardians[0]) },
    { keyId: guardians[2].pq.keyId, signatures: signHybridObject({ ...propose, intent: "complete_recovery" }, guardians[2]) },
  ], guardians, NOW + 100);
  expect("gov-04", "government program", "recovery does not finish before the timelock", tooSoon.ok === false && tooSoon.reason === "timelock", { reason: tooSoon.reason });
  const completeBody = { protocol: STANDARD.id, version: STANDARD.version, intent: "complete_recovery", token_id: "program-credential-9", new_owner_key_id: successor.pq.keyId };
  const done = completeRecovery(again.record, completeBody, [
    { keyId: guardians[0].pq.keyId, signatures: signHybridObject(completeBody, guardians[0]) },
    { keyId: guardians[2].pq.keyId, signatures: signHybridObject(completeBody, guardians[2]) },
  ], guardians, NOW + 86_400);
  expect("gov-05", "government program", "two guardians finish recovery after the timelock", done.ok === true && done.record.ownerKeyId === successor.pq.keyId, {
    newOwnerKeyId: short(successor.pq.keyId),
  });

  const revoked = transition(held.result.state, program, { intent: "revoke" }, binding);
  expect("gov-06", "government program", "the holder can revoke", revoked.result.ok === true && revoked.result.state.status === "revoked", {
    tokenId: "program-credential-9",
    status: revoked.result.state?.status,
  });

  const handoff = transition(assay.result.state, lab, { intent: "transfer", to_key_id: partner.pq.keyId }, binding);
  expect("lab-06", "research lab", "transfer moves the owner key id", handoff.result.ok === true && handoff.result.state.ownerKeyId === partner.pq.keyId, {
    from: short(lab.pq.keyId),
    to: short(partner.pq.keyId),
  });

  const mlOnly = applyHybrid(assay.result.state, assay.intent, { mlDsa: assay.signatures.mlDsa }, assay.publicKeys, NOW, binding);
  expect("dev-01", "developer check", "ML-DSA without Ed25519 is not this standard", mlOnly.ok === false, { reason: mlOnly.reason });

  return {
    standard: STANDARD.id,
    version: STANDARD.version,
    chainId: CHAIN,
    contract: CONTRACT,
    chainVerifiesPqSignatures: false,
    checks: evidence.length,
    passed: evidence.filter((row) => row.ok).length,
    cases: evidence,
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    const report = runUserCases();
    mkdirSync(new URL("./evidence/", import.meta.url), { recursive: true });
    writeFileSync(new URL("./evidence/user-e2e.json", import.meta.url), `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`${report.passed}/${report.checks} user checks passed\n`);
  } catch (error) {
    if (error.evidence) {
      mkdirSync(new URL("./evidence/", import.meta.url), { recursive: true });
      writeFileSync(new URL("./evidence/user-e2e.json", import.meta.url), `${JSON.stringify({ passed: error.evidence.filter((row) => row.ok).length, cases: error.evidence }, null, 2)}\n`);
    }
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
}
