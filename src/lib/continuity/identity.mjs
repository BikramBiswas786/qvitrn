// @ts-nocheck
/**
 * qv-id@1
 * Selective disclosure under ML-DSA-87 and SLH-DSA-SHA2-256f.
 * A presentation names one verifier and one challenge that verifier issued.
 * A different verifier refuses it. Accept also needs the login head file.
 * A verifier object copied without that file refuses, even inside 60 seconds.
 * A head file saved before the spend can still accept until it is replaced or the proof is 60 seconds old.
 * Not OIDC, not SD-JWT, not FHE, not an audit.
 */
import { sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";
import { canonical } from "./envelope.mjs";

const MAX_LIFE = 60_000;
const te = new TextEncoder();

function fail(detail) {
  return { ok: false, detail };
}

function b64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function unb64(text) {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function hexHash(text) {
  return bytesToHex(sha512(te.encode(text)));
}

function pairHash(left, right) {
  const [a, b] = left < right ? [left, right] : [right, left];
  return hexHash(`qv-id@1\npair\n${a}\n${b}`);
}

function leafHash(key, value, salt) {
  return hexHash(`qv-id@1\nclaim\n${salt}\n${key}\n${value}`);
}

function buildTree(leaves) {
  const proofs = leaves.map(() => []);
  let layer = leaves.map((leaf, index) => ({ hash: leaf, cover: [index] }));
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

function walk(leaf, proof, root) {
  if (!Array.isArray(proof) || proof.length > 8) return false;
  if (!/^[0-9a-f]{128}$/.test(leaf) || !/^[0-9a-f]{128}$/.test(root)) return false;
  let acc = leaf;
  for (const sibling of proof) {
    if (!/^[0-9a-f]{128}$/.test(sibling)) return false;
    acc = pairHash(acc, sibling);
  }
  return acc === root;
}

function fingerprint(publicKey) {
  return `sha512:${bytesToHex(sha512(publicKey))}`;
}

function signedBytes(statement) {
  return te.encode(`qv-id@1|${bytesToHex(sha512(te.encode(canonical(statement))))}`);
}

const directory = new Map();

function slot(id) {
  if (!directory.has(id)) directory.set(id, { issued: new Set(), spent: new Set() });
  return directory.get(id);
}

export function createVerifier(id = bytesToHex(randomBytes(8))) {
  if (typeof id !== "string" || id.length < 4 || id.length > 80) return fail("verifier refused");
  directory.set(id, { issued: new Set(), spent: new Set() });
  return { ok: true, verifier: { type: "qv-verifier@1", id, issued: [], spent: [] } };
}

function headOf(id) {
  const book = slot(id);
  return { type: "qv-login-head@1", id, seq: book.seq || 0, issued: [...book.issued], spent: [...book.spent] };
}

export function issueChallenge(verifier) {
  if (verifier?.type !== "qv-verifier@1" || !Array.isArray(verifier.issued) || !Array.isArray(verifier.spent)) return fail("verifier refused");
  const challenge = bytesToHex(randomBytes(16));
  const book = slot(verifier.id);
  book.issued.add(challenge);
  const head = headOf(verifier.id);
  return { ok: true, challenge, verifier: { ...verifier, issued: [...book.issued] }, head };
}

export function mergeVerifiers(left, right) {
  if (left?.type !== "qv-verifier@1" || right?.type !== "qv-verifier@1") return fail("verifier refused");
  if (left.id !== right.id) return fail("wrong verifier");
  return {
    ok: true,
    verifier: {
      type: "qv-verifier@1",
      id: left.id,
      issued: [...new Set([...(left.issued || []), ...(right.issued || [])])],
      spent: [...new Set([...(left.spent || []), ...(right.spent || [])])],
    },
    detail: "Verifier files merged.",
  };
}

export function issueCredential(claims) {
  const entries = Object.entries(claims || {}).filter(([key, value]) => typeof key === "string" && typeof value === "string" && key.length > 0 && key.length < 40 && value.length > 0 && value.length < 80);
  if (entries.length < 2 || entries.length > 8) return fail("credential refused");
  entries.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const holder = ml_dsa87.keygen();
  const salts = entries.map(() => bytesToHex(randomBytes(16)));
  const leaves = entries.map(([key, value], index) => leafHash(key, value, salts[index]));
  const tree = buildTree(leaves);
  const statement = {
    type: "qv-id@1",
    environment: "synthetic",
    root: tree.root,
    claimCount: entries.length,
    holder: fingerprint(holder.publicKey),
    merkle: "SHA-512-sorted-pair",
    maySpend: false,
    curve: "none",
    liveTopic: false,
    limits: ["not OIDC", "not SD-JWT", "not FHE", "a different verifier refuses the proof", "the verifier object is not enough; the head file is required"],
  };
  const dsa = ml_dsa87.keygen();
  const slh = slh_dsa_sha2_256f.keygen();
  const bytes = signedBytes(statement);
  const credential = {
    type: "qv-id@1",
    statement,
    claims: Object.fromEntries(entries),
    salts,
    proofs: tree.proofs,
    holderPublic: b64(holder.publicKey),
    holderSecret: b64(holder.secretKey),
    signatures: {
      mlDsa87: { algorithm: "ML-DSA-87", publicKey: b64(dsa.publicKey), value: b64(ml_dsa87.sign(bytes, dsa.secretKey)) },
      slhDsa: { algorithm: "SLH-DSA-SHA2-256f", publicKey: b64(slh.publicKey), value: b64(slh_dsa_sha2_256f.sign(bytes, slh.secretKey)) },
    },
  };
  return { ok: true, credential, detail: "Credential issued. The holder key is not the issuer key." };
}

function verifyCredential(credential) {
  const statement = credential?.statement;
  if (statement?.type !== "qv-id@1" || statement.maySpend !== false || statement.curve !== "none") return fail("credential refused");
  if (!credential.signatures?.mlDsa87 || !credential.signatures?.slhDsa) return fail("both category-5 signatures are required");
  const bytes = signedBytes(statement);
  let dsaOk = false;
  let slhOk = false;
  try {
    dsaOk = ml_dsa87.verify(unb64(credential.signatures.mlDsa87.value), bytes, unb64(credential.signatures.mlDsa87.publicKey));
    slhOk = slh_dsa_sha2_256f.verify(unb64(credential.signatures.slhDsa.value), bytes, unb64(credential.signatures.slhDsa.publicKey));
  } catch {
    return fail("credential refused");
  }
  if (!dsaOk || !slhOk) return fail("credential refused");
  if (fingerprint(unb64(credential.holderPublic)) !== statement.holder) return fail("credential refused");
  return { ok: true };
}

export function present(credential, fields, challenge, verifierId, iat) {
  const verdict = verifyCredential(credential);
  if (!verdict.ok) return verdict;
  if (!Array.isArray(fields) || fields.length < 1 || typeof challenge !== "string" || typeof verifierId !== "string" || !Number.isInteger(iat)) return fail("presentation refused");
  const disclosed = [];
  for (const key of fields) {
    const index = Object.keys(credential.claims).sort().indexOf(key);
    if (index < 0 || credential.claims[key] == null) return fail("presentation refused");
    disclosed.push({ key, value: credential.claims[key], salt: credential.salts[index], proof: credential.proofs[index] });
  }
  const body = {
    type: "qv-present@1",
    root: credential.statement.root,
    verifierId,
    challenge,
    iat,
    exp: iat + MAX_LIFE,
    nonce: bytesToHex(randomBytes(16)),
    disclosed,
    holder: credential.holderPublic,
  };
  const presentation = { ...body, credential: publicCredential(credential), value: b64(ml_dsa87.sign(te.encode(canonical(body)), unb64(credential.holderSecret))) };
  const hidden = Object.keys(credential.claims).filter((key) => !fields.includes(key));
  const text = JSON.stringify(presentation);
  if (hidden.some((key) => text.includes(credential.claims[key]))) return fail("presentation leaked a hidden claim");
  return { ok: true, presentation, detail: "Presentation binds one verifier and expires in 60 seconds." };
}

function publicCredential(credential) {
  return { type: credential.type, statement: credential.statement, holderPublic: credential.holderPublic, signatures: credential.signatures };
}

export function acceptPresentation(verifier, presentation, now, head) {
  if (verifier?.type !== "qv-verifier@1" || !presentation || presentation.type !== "qv-present@1") return fail("login refused");
  if (presentation.verifierId !== verifier.id) return fail("wrong verifier");
  if (!Number.isInteger(presentation.iat) || !Number.isInteger(presentation.exp) || !Number.isInteger(now)) return fail("stale login");
  if (presentation.exp - presentation.iat !== MAX_LIFE || now < presentation.iat || now > presentation.exp) return fail("stale login");
  if (head?.type !== "qv-login-head@1" || head.id !== verifier.id || !Array.isArray(head.issued) || !Array.isArray(head.spent)) return fail("head file required");
  if (!head.issued.includes(presentation.challenge)) return fail("challenge was not issued here");
  if (head.spent.includes(presentation.nonce)) return fail("login replay refused");
  const credential = presentation.credential;
  const signed = verifyCredential(credential);
  if (!signed.ok) return signed;
  if (credential.statement.root !== presentation.root || presentation.holder !== credential.holderPublic) return fail("login refused");
  const body = {
    type: presentation.type,
    root: presentation.root,
    verifierId: presentation.verifierId,
    challenge: presentation.challenge,
    iat: presentation.iat,
    exp: presentation.exp,
    nonce: presentation.nonce,
    disclosed: presentation.disclosed,
    holder: presentation.holder,
  };
  let holderOk = false;
  try {
    holderOk = ml_dsa87.verify(unb64(presentation.value), te.encode(canonical(body)), unb64(presentation.holder));
  } catch {
    holderOk = false;
  }
  if (!holderOk) return fail("login refused");
  if (!Array.isArray(presentation.disclosed) || presentation.disclosed.length < 1) return fail("login refused");
  for (const item of presentation.disclosed) {
    if (!item || typeof item.key !== "string" || typeof item.value !== "string" || typeof item.salt !== "string") return fail("login refused");
    if (!walk(leafHash(item.key, item.value, item.salt), item.proof, presentation.root)) return fail("login refused");
  }
  const book = slot(verifier.id);
  book.spent.add(presentation.nonce);
  book.seq = (head.seq || 0) + 1;
  const nextHead = headOf(verifier.id);
  return {
    ok: true,
    claims: Object.fromEntries(presentation.disclosed.map((item) => [item.key, item.value])),
    verifier: { ...verifier, spent: [...new Set([...verifier.spent, ...nextHead.spent])] },
    head: nextHead,
    detail: "Login accepted.",
  };
}

export async function rehearseIdentity(now = 1_700_000_000_000) {
  const started = Date.now();
  const issued = issueCredential({ handle: "hidden-handle", desk: "recovery-desk" });
  const madeA = createVerifier("verifier-a");
  const madeB = createVerifier("verifier-b");
  if (!issued.ok || !madeA.ok || !madeB.ok) return { ok: false, steps: [{ id: "issue", ok: false, detail: "credential refused" }], ms: 0, status: "Identity failed." };
  const challenged = issueChallenge(madeA.verifier);
  const other = issueChallenge(madeB.verifier);
  const shown = challenged.ok ? present(issued.credential, ["desk"], challenged.challenge, madeA.verifier.id, now) : fail("presentation refused");
  const priorHead = challenged.ok ? JSON.parse(JSON.stringify(challenged.head)) : null;
  const accepted = shown.ok && other.ok ? acceptPresentation(challenged.verifier, shown.presentation, now + 1000, challenged.head) : fail("login refused");
  const wrong = shown.ok ? acceptPresentation(other.verifier, shown.presentation, now + 1000, other.head) : fail("wrong verifier");
  const replay = accepted.ok ? acceptPresentation(accepted.verifier, shown.presentation, now + 1000, accepted.head) : fail("login replay refused");
  const staleCopy = challenged.ok ? JSON.parse(JSON.stringify(challenged.verifier)) : null;
  const clone = shown.ok && staleCopy ? acceptPresentation(staleCopy, shown.presentation, now + 1000) : fail("login refused");
  const loaded = shown.ok && staleCopy && accepted.ok ? acceptPresentation(staleCopy, shown.presentation, now + 1000, accepted.head) : fail("login replay refused");
  const oldHead = shown.ok && staleCopy && priorHead ? acceptPresentation(staleCopy, shown.presentation, now + 1000, priorHead) : fail("login refused");
  const expired = shown.ok && staleCopy ? acceptPresentation(JSON.parse(JSON.stringify(staleCopy)), shown.presentation, now + MAX_LIFE + 1, priorHead) : fail("stale login");
  const merged = accepted.ok ? mergeVerifiers(staleCopy, accepted.verifier) : fail("verifier refused");
  const afterMerge = merged.ok && shown.ok ? acceptPresentation(merged.verifier, shown.presentation, now + 1000, accepted.head) : fail("login replay refused");
  const text = JSON.stringify(shown.ok ? shown.presentation : {});
  const steps = [
    { id: "hidden-claim", ok: shown.ok === true && !text.includes("hidden-handle") && text.includes("recovery-desk") && !text.includes(issued.credential.holderSecret), detail: "Hidden claim stayed hidden." },
    { id: "login-ok", ok: accepted.ok === true && accepted.claims.desk === "recovery-desk" && accepted.claims.handle == null, detail: "Login accepted." },
    { id: "wrong-verifier", ok: wrong.detail === "wrong verifier", detail: "Wrong verifier." },
    { id: "login-replay", ok: replay.detail === "login replay refused", detail: "Login replay refused." },
    { id: "stale-copy-inside-window", ok: clone.detail === "head file required", detail: "A verifier copy without the head file was refused." },
    { id: "loaded-head-refused", ok: loaded.detail === "login replay refused", detail: "The same copy refused the proof once it loaded the updated head." },
    { id: "prespend-head", ok: oldHead.ok === true, detail: "A head file saved before the spend still accepts inside 60 seconds." },
    { id: "stale-copy-after-window", ok: expired.detail === "stale login", detail: "That copy refuses the proof after 60 seconds." },
    { id: "merged-verifier", ok: merged.ok === true && afterMerge.detail === "login replay refused", detail: "Verifier files merged." },
  ];
  const ok = steps.every((step) => step.ok);
  const ms = Date.now() - started;
  return {
    ok,
    steps,
    ms,
    status: ok ? `Hidden claim stayed hidden. Wrong verifier. Head file required. Updated head refused the copy. Verifier files merged. ${ms} ms. Not OIDC. Not FHE.` : `Identity failed. ${steps.filter((step) => !step.ok).map((step) => step.id).join(", ")}`,
  };
}
