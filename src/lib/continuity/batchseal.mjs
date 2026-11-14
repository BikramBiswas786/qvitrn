/**
 * qv-batch-seal@2
 * One ML-DSA-87 signature and one SLH-DSA-SHA2-256f signature over a SHA-512 Merkle root.
 * A public ticket proves one line and does not carry the others.
 * A sealed line is AES-256-GCM under ML-KEM-1024 + P-384 + X25519. The recipient
 * fingerprint sits inside the signed statement, so a different key does not open it.
 * SHA-512 is the binding because a quantum collision search on SHA-384 is the cheap
 * target under a category-5 signature. This domain is not q-vitrn/merkle@1.
 * Does not write the Hedera topic, does not use ML-DSA-65, and does not read vault@2.
 * One process. Not two devices. Not an audit.
 */
import { createSigner, pinnedDual } from "../trust/trust.mjs";
import { gcm } from "@noble/ciphers/aes.js";
import { sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";
import { canonical } from "./envelope.mjs";
import { hybridDecapsulate, hybridEncapsulate, hybridKeygen } from "./hybrid3.mjs";

export const BATCH_TYPE = "qv-batch-seal@2";
export const TICKET_TYPE = "qv-batch-ticket@2";
export const DSA_ID = "ML-DSA-87";
export const SLH_ID = "SLH-DSA-SHA2-256f";
export const HASH_ID = "SHA-512-sorted-pair";
const MAX_LEAVES = 32;
const te = new TextEncoder();
const verified = new Map();

/** @param {Uint8Array | number[]} bytes */
function b64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

/** @param {string} text */
function unb64(text) {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** @param {any} [text] */
function hexHash(text) {
  return bytesToHex(sha512(te.encode(text)));
}

/** @param {any} [publicKey] */
function fingerprint(publicKey) {
  return `sha512:${bytesToHex(sha512(publicKey))}`;
}

/** @param {any} [text] */
export function leafHash(text) {
  return hexHash(`qv-batch-seal@2\nleaf\n${text}`);
}

/** @param {any} [kem] @param {any} [nonce] @param {any} [cipher] */
function sealedLeaf(kem, nonce, cipher) {
  return hexHash(`qv-batch-seal@2\nsealed\n${bytesToHex(kem)}\n${bytesToHex(nonce)}\n${bytesToHex(cipher)}`);
}

/** @param {any} [left] @param {any} [right] */
function pairHash(left, right) {
  const [a, b] = left < right ? [left, right] : [right, left];
  return hexHash(`qv-batch-seal@2\npair\n${a}\n${b}`);
}

/** @param {any} [leaves] */
function buildTree(leaves) {
  const proofs = leaves.map(() => []);
  let layer = leaves.map(/** @param {any} [leaf] @param {any} [index] */ (leaf, index) => ({ hash: leaf, cover: [index] }));
  while (layer.length > 1) {
    const next = [];
    for (let i = 0; i < layer.length; i += 2) {
      const left = layer[i];
      const right = layer[i + 1];
      if (!right) {
        next.push(left);
        continue;
      }
      for (const index of left.cover) proofs[index].push(right.hash);
      for (const index of right.cover) proofs[index].push(left.hash);
      next.push({ hash: pairHash(left.hash, right.hash), cover: [...left.cover, ...right.cover] });
    }
    layer = next;
  }
  return { root: layer[0].hash, proofs };
}

/** @param {any} [leaf] @param {any} [proof] @param {any} [root] */
function walk(leaf, proof, root) {
  if (!Array.isArray(proof) || proof.length > 16) return false;
  if (!/^[0-9a-f]{128}$/.test(leaf) || !/^[0-9a-f]{128}$/.test(root)) return false;
  let acc = leaf;
  for (const sibling of proof) {
    if (!/^[0-9a-f]{128}$/.test(sibling)) return false;
    acc = pairHash(acc, sibling);
  }
  return acc === root;
}

/** @param {any} [statement] */
function signedBytes(statement) {
  return te.encode(`qv-batch-seal@2|${bytesToHex(sha512(te.encode(canonical(statement))))}`);
}

function limits() {
  return [
    "one ML-DSA-87 and one SLH-DSA-SHA2-256f cover the root, not each line",
    "SHA-512 sorted-pair binding; a SHA-384 label is refused",
    "a public ticket shows one line and not the others",
    "a sealed line is AES-256-GCM under ML-KEM-1024, P-384, and X25519",
    "the recipient fingerprint is inside the signature",
    "a sealing batch only: no mailbox, share codec, or login",
    "not the paid Hedera stamp and not ML-DSA-65",
    "both keys must be pinned in the verifier's own trust root; keys carried in the pack are refused",
    "one process, not two devices, not an audit",
    "does not open vault@2",
  ];
}

/** @param {any} [statement] @param {any} [signing] */
function signStatement(statement, signing) {
  const bytes = signedBytes(statement);
  return {
    label: "SIMULATED_DUAL_SIGNATURE",
    message: "One process. Not two devices. Both are NIST category 5. They cover the Merkle root, not each line separately.",
    mlDsa87: { algorithm: DSA_ID, publicKey: b64(signing.dsaPk), value: b64(ml_dsa87.sign(bytes, signing.dsaSk)) },
    slhDsa: { algorithm: SLH_ID, publicKey: b64(signing.slhPk), value: b64(slh_dsa_sha2_256f.sign(bytes, signing.slhSk)) },
  };
}

/**
 * A refusal. Typed loosely so callers can read fields of the success shape after checking ok.
 * @param {string} detail
 * @returns {any}
 */
function fail(detail) {
  return { ok: false, detail };
}

export const BATCH_PURPOSE = "batch-seal";

/** @param {any} [statement] @param {any} [signatures] @param {any} [trust] */
function verifyStatement(statement, signatures, trust) {
  if (statement?.type !== BATCH_TYPE) return fail("not a qv-batch-seal@2 statement");
  if (statement.merkle !== HASH_ID) return fail("hash was downgraded");
  if (statement.mode !== "public" && statement.mode !== "sealed") return fail("unknown mode");
  if (statement.mode === "public" && statement.recipient !== null) return fail("public batch has no recipient");
  if (statement.mode === "sealed" && (typeof statement.recipient !== "string" || !statement.recipient.startsWith("sha512:"))) {
    return fail("sealed batch has no recipient");
  }
  if (statement.liveTopic !== false) return fail("this object does not write the topic");
  if (!signatures?.mlDsa87 || !signatures?.slhDsa) return fail("both category-5 signatures are required");
  if (signatures.mlDsa87.algorithm !== DSA_ID || signatures.slhDsa.algorithm !== SLH_ID) {
    return fail("unknown or downgraded signature algorithm");
  }
  if (statement.signatures?.[0] !== DSA_ID || statement.signatures?.[1] !== SLH_ID) return fail("statement is not category 5");
  let stamp = "";
  try {
    stamp = bytesToHex(sha512(te.encode(canonical(statement))));
  } catch (/** @type {any} */ error) {
    return fail(error.message);
  }
  const key = `${stamp}|${signatures.mlDsa87.publicKey}|${signatures.mlDsa87.value}|${signatures.slhDsa.publicKey}|${signatures.slhDsa.value}`;
  if (!pinnedDual(trust, BATCH_PURPOSE, signatures)) return fail("batch keys are not pinned in your trust root");
  const cached = verified.get(key);
  if (cached) return cached;
  let bytes;
  try {
    bytes = signedBytes(statement);
  } catch (/** @type {any} */ error) {
    return fail(error.message);
  }
  let dsaOk = false;
  let slhOk = false;
  try {
    dsaOk = ml_dsa87.verify(unb64(signatures.mlDsa87.value), bytes, unb64(signatures.mlDsa87.publicKey));
  } catch {
    dsaOk = false;
  }
  if (!dsaOk) return fail("ML-DSA-87 did not verify");
  try {
    slhOk = slh_dsa_sha2_256f.verify(unb64(signatures.slhDsa.value), bytes, unb64(signatures.slhDsa.publicKey));
  } catch {
    slhOk = false;
  }
  if (!slhOk) return fail("SLH-DSA-SHA2-256f did not verify");
  const result = { ok: true, detail: "" };
  if (verified.size > 24) verified.clear();
  verified.set(key, result);
  return result;
}

/** @param {any} [pack] */
function recordsMatch(pack) {
  if (!Array.isArray(pack?.leaves) || pack.leaves.length !== pack.statement?.count) return false;
  const indexes = pack.leaves.map(/** @param {any} [item] */ (item) => item.index);
  return new Set(indexes).size === indexes.length;
}

/** @param {any} [lines] */
function checkLines(lines) {
  if (!Array.isArray(lines) || lines.length < 2 || lines.length > MAX_LEAVES) return "a batch needs 2 to 32 lines";
  if (lines.some((line) => typeof line !== "string" || line.length < 1 || line.length > 4000)) return "each line must be 1 to 4000 characters";
  return "";
}

/** @param {any} [statement] @param {any} [leaves] @param {any} [extras] @param {any} [started] @param {any} [signer] */
function finish(statement, leaves, extras, started, signer) {
  const { dsa, slh } = signer;
  const signatures = signStatement(statement, { dsaPk: dsa.publicKey, dsaSk: dsa.secretKey, slhPk: slh.publicKey, slhSk: slh.secretKey });
  const pack = { type: BATCH_TYPE, statement, signatures, leaves, ...extras };
  if (JSON.stringify(pack).includes("secretKey")) return fail("secret leaked into the pack");
  return {
    ok: true,
    pack,
    trust: signer.trust,
    ms: Date.now() - started,
    detail: `One category-5 pair covers ${leaves.length} lines. The topic stamp was not used.`,
  };
}

/** @param {any} [lines] */
export function sealBatch(lines, signer = createSigner(BATCH_PURPOSE)) {
  const started = Date.now();
  const problem = checkLines(lines);
  if (problem) return fail(problem);
  const leaves = lines.map(/** @param {any} [line] */ (line) => leafHash(line));
  if (new Set(leaves).size !== leaves.length) return fail("duplicate lines are refused");
  const tree = buildTree(leaves);
  const statement = {
    type: BATCH_TYPE,
    environment: "synthetic",
    mode: "public",
    merkle: HASH_ID,
    root: tree.root,
    count: lines.length,
    recipient: null,
    signatures: [DSA_ID, SLH_ID],
    liveTopic: false,
    limits: limits(),
  };
  const packed = leaves.map(/** @param {any} [leaf] @param {any} [index] */ (leaf, index) => ({ index, leaf, proof: tree.proofs[index] }));
  return finish(statement, packed, {}, started, signer);
}

/** @param {any} [lines] */
export function sealDispatch(lines, signer = createSigner(BATCH_PURPOSE)) {
  const started = Date.now();
  const problem = checkLines(lines);
  if (problem) return fail(problem);
  const recipientKeys = hybridKeygen();
  const wrapped = lines.map(/** @param {any} [line] */ (line) => {
    const enc = hybridEncapsulate(recipientKeys.publicKey);
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const cipher = gcm(enc.sharedSecret, nonce).encrypt(te.encode(line));
    return { kem: enc.cipherText, nonce, cipher, leaf: sealedLeaf(enc.cipherText, nonce, cipher) };
  });
  if (new Set(wrapped.map(/** @param {any} [item] */ (item) => item.leaf)).size !== wrapped.length) return fail("duplicate lines are refused");
  const tree = buildTree(wrapped.map(/** @param {any} [item] */ (item) => item.leaf));
  const statement = {
    type: BATCH_TYPE,
    environment: "synthetic",
    mode: "sealed",
    merkle: HASH_ID,
    root: tree.root,
    count: lines.length,
    recipient: fingerprint(recipientKeys.publicKey),
    signatures: [DSA_ID, SLH_ID],
    liveTopic: false,
    limits: limits(),
  };
  const packed = wrapped.map(/** @param {any} [item] @param {any} [index] */ (item, index) => ({
    index,
    leaf: item.leaf,
    proof: tree.proofs[index],
    kem: b64(item.kem),
    nonce: b64(item.nonce),
    cipher: b64(item.cipher),
  }));
  const sealed = finish(
    statement,
    packed,
    { recipientPublicKey: b64(recipientKeys.publicKey) },
    started,
    signer,
  );
  if (!sealed.ok) return sealed;
  const body = JSON.stringify(sealed.pack);
  if (lines.some(/** @param {any} [line] */ (line) => line.length >= 8 && body.includes(line))) return fail("plaintext leaked into the pack");
  return {
    ok: true,
    pack: sealed.pack,
    trust: sealed.trust,
    recipient: { publicKey: b64(recipientKeys.publicKey), secretKey: b64(recipientKeys.secretKey) },
    ms: sealed.ms,
    detail: sealed.detail,
  };
}

/** @param {any} [pack] @param {any} [text] @param {any} [trust] */
export function verifyLine(pack, text, trust) {
  if (!pack || pack.type !== BATCH_TYPE) return fail("not a qv-batch-seal@2 pack");
  if (pack.statement?.mode === "sealed") return fail("sealed batch has no plaintext line to show");
  const checked = verifyStatement(pack.statement, pack.signatures, trust);
  if (!checked.ok) return checked;
  if (!recordsMatch(pack)) return fail("batch records do not match the signature");
  if (typeof text !== "string" || text.length < 1) return fail("line missing");
  const leaf = leafHash(text);
  const record = pack.leaves?.find(/** @param {any} [item] */ (item) => item.leaf === leaf);
  if (!record) return fail("that line is not in this batch");
  if (record.cipher || record.kem) return fail("public batch must not carry a ciphertext");
  if (!walk(record.leaf, record.proof ?? [], pack.statement.root)) return fail("inclusion proof did not reach the signed root");
  return { ok: true, detail: `Line ${record.index + 1} of ${pack.statement.count} is under the signed root.` };
}

/** @param {any} [pack] @param {any} [text] @param {any} [trust] */
export function cutTicket(pack, text, trust) {
  if (pack?.statement?.mode !== "public") return fail("sealed lines use a sealed ticket");
  const checked = verifyLine(pack, text, trust);
  if (!checked.ok) return checked;
  const leaf = leafHash(text);
  const record = pack.leaves.find(/** @param {any} [item] */ (item) => item.leaf === leaf);
  return {
    ok: true,
    ticket: {
      type: TICKET_TYPE,
      statement: pack.statement,
      signatures: pack.signatures,
      index: record.index,
      leaf: record.leaf,
      proof: record.proof,
    },
    detail: "ticket carries one line, not the rest of the list",
  };
}

/** @param {any} [ticket] @param {any} [text] @param {any} [trust] */
export function verifyTicket(ticket, text, trust) {
  if (ticket?.type !== TICKET_TYPE) return fail("not a qv-batch-ticket@2");
  if (ticket.statement?.mode !== "public") return fail("not a public ticket");
  const checked = verifyStatement(ticket.statement, ticket.signatures, trust);
  if (!checked.ok) return checked;
  if (typeof text !== "string" || leafHash(text) !== ticket.leaf) return fail("that line is not this ticket");
  if (!Number.isInteger(ticket.index) || ticket.index < 0 || ticket.index >= ticket.statement.count) return fail("that line is not this ticket");
  if (!walk(ticket.leaf, ticket.proof ?? [], ticket.statement.root)) return fail("inclusion proof did not reach the signed root");
  return { ok: true, detail: `Line ${ticket.index + 1} of ${ticket.statement.count} is under the signed root.` };
}

/** @param {any} [statement] @param {any} [signatures] @param {any} [recipientPublicKey] @param {any} [record] @param {any} [secretKeyB64] @param {any} [trust] */
function openRecord(statement, signatures, recipientPublicKey, record, secretKeyB64, trust) {
  const checked = verifyStatement(statement, signatures, trust);
  if (!checked.ok) return checked;
  let recipientKey;
  try {
    recipientKey = unb64(recipientPublicKey);
  } catch {
    return fail("recipient key does not match the signature");
  }
  if (fingerprint(recipientKey) !== statement.recipient) return fail("recipient key does not match the signature");
  if (!record?.kem || !record.nonce || !record.cipher) return fail("sealed line missing");
  let kem;
  let nonce;
  let cipher;
  try {
    kem = unb64(record.kem);
    nonce = unb64(record.nonce);
    cipher = unb64(record.cipher);
  } catch {
    return fail("sealed line is not readable");
  }
  const leaf = sealedLeaf(kem, nonce, cipher);
  if (leaf !== record.leaf || !walk(leaf, record.proof ?? [], statement.root)) return fail("inclusion proof did not reach the signed root");
  try {
    const dek = hybridDecapsulate(kem, unb64(secretKeyB64));
    const plaintext = new TextDecoder().decode(gcm(dek, nonce).decrypt(cipher));
    return { ok: true, plaintext, detail: `Line ${record.index + 1} opened with the recipient key.` };
  } catch {
    return fail("wrong key refused");
  }
}

/** @param {any} [pack] @param {any} [secretKeyB64] @param {any} [index] @param {any} [trust] */
export function openSealed(pack, secretKeyB64, index, trust) {
  if (!pack || pack.type !== BATCH_TYPE || pack.statement?.mode !== "sealed") return fail("not a sealed batch");
  if (!recordsMatch(pack)) return fail("batch records do not match the signature");
  const record = pack.leaves?.find(/** @param {any} [item] */ (item) => item.index === index);
  return openRecord(pack.statement, pack.signatures, pack.recipientPublicKey, record, secretKeyB64, trust);
}

/** @param {any} [pack] @param {any} [index] @param {any} [trust] */
export function cutSealedTicket(pack, index, trust) {
  if (!pack || pack.type !== BATCH_TYPE || pack.statement?.mode !== "sealed") return fail("not a sealed batch");
  const checked = verifyStatement(pack.statement, pack.signatures, trust);
  if (!checked.ok) return checked;
  if (!recordsMatch(pack)) return fail("batch records do not match the signature");
  const record = pack.leaves?.find(/** @param {any} [item] */ (item) => item.index === index);
  if (!record) return fail("line missing");
  return {
    ok: true,
    ticket: {
      type: TICKET_TYPE,
      statement: pack.statement,
      signatures: pack.signatures,
      recipientPublicKey: pack.recipientPublicKey,
      index: record.index,
      leaf: record.leaf,
      proof: record.proof,
      kem: record.kem,
      nonce: record.nonce,
      cipher: record.cipher,
    },
    detail: "sealed ticket carries one ciphertext, not the other lines",
  };
}

/** @param {any} [ticket] @param {any} [secretKeyB64] @param {any} [trust] */
export function openSealedTicket(ticket, secretKeyB64, trust) {
  if (ticket?.type !== TICKET_TYPE || ticket.statement?.mode !== "sealed") return fail("not a sealed ticket");
  return openRecord(ticket.statement, ticket.signatures, ticket.recipientPublicKey, ticket, secretKeyB64, trust);
}

/** @param {any} [pack] @param {any} [trust] */
export function openWithForeignKey(pack, trust) {
  const other = hybridKeygen();
  const result = openSealed(pack, b64(other.secretKey), 0, trust);
  return { ok: result.ok, detail: result.detail };
}

/** @param {any} [pack] */
export function batchCost(pack) {
  const count = pack?.statement?.count ?? 0;
  const signatureChars = JSON.stringify(pack?.signatures ?? {}).length;
  const ticketChars = JSON.stringify(pack?.leaves?.[0] ?? {}).length;
  return {
    count,
    signatureChars,
    ticketChars,
    perLineChars: count ? Math.round(signatureChars / count + ticketChars) : 0,
    separateSlhChars: count ? signatureChars * count : 0,
  };
}
