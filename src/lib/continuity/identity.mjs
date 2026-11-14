/**
 * qv-id@1
 * Selective disclosure under ML-DSA-87 and SLH-DSA-SHA2-256f.
 * A presentation names one verifier and one challenge that verifier issued.
 * A different verifier refuses it. Accept needs the head file and a ticket key.
 * That ticket key is not in the verifier and not in the head file.
 * A saved head cannot read the claims. This process can, once.
 * The disclosed claims are an SD-JWT tilde form signed with ML-DSA-87, then sealed to the ticket.
 * An authorization code is redeemed once in this process. A saved code string is not enough.
 * The ticket bytes are wiped after accept. Not a public issuer. Not FHE. Not an audit.
 */
import { createSigner, foreignTrust, isPinned, pinnedDual } from "../trust/trust.mjs";
import { gcm } from "@noble/ciphers/aes.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";
import { canonical } from "./envelope.mjs";
import { hybridDecapsulate, hybridEncapsulate, hybridKeygen } from "./hybrid3.mjs";

const MAX_LIFE = 60_000;
const te = new TextEncoder();

/**
 * A refusal. Typed loosely so callers can read fields of the success shape after checking ok.
 * @param {string} detail
 * @returns {any}
 */
function fail(detail) {
  return { ok: false, detail };
}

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

/** @param {any} [left] @param {any} [right] */
function pairHash(left, right) {
  const [a, b] = left < right ? [left, right] : [right, left];
  return hexHash(`qv-id@1\npair\n${a}\n${b}`);
}

/** @param {any} [key] @param {any} [value] @param {any} [salt] */
function leafHash(key, value, salt) {
  return hexHash(`qv-id@1\nclaim\n${salt}\n${key}\n${value}`);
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
  if (!Array.isArray(proof) || proof.length > 8) return false;
  if (!/^[0-9a-f]{128}$/.test(leaf) || !/^[0-9a-f]{128}$/.test(root)) return false;
  let acc = leaf;
  for (const sibling of proof) {
    if (!/^[0-9a-f]{128}$/.test(sibling)) return false;
    acc = pairHash(acc, sibling);
  }
  return acc === root;
}

/** @param {any} [publicKey] */
function fingerprint(publicKey) {
  return `sha512:${bytesToHex(sha512(publicKey))}`;
}

/** @param {any} [statement] */
function signedBytes(statement) {
  return te.encode(`qv-id@1|${bytesToHex(sha512(te.encode(canonical(statement))))}`);
}

const directory = new Map();
const tickets = new Map();
const codes = new Map();

/** @param {any} [id] */
function slot(id) {
  if (!directory.has(id)) directory.set(id, { issued: new Set(), spent: new Set() });
  return directory.get(id);
}

export function parkTickets() {
  const saved = new Map(tickets);
  tickets.clear();
  return () => {
    for (const [key, value] of saved) if (!tickets.has(key)) tickets.set(key, value);
    saved.clear();
  };
}

export function createVerifier(id = bytesToHex(randomBytes(8))) {
  if (typeof id !== "string" || id.length < 4 || id.length > 80) return fail("verifier refused");
  directory.set(id, { issued: new Set(), spent: new Set() });
  return { ok: true, verifier: { type: "qv-verifier@1", id, issued: [], spent: [] } };
}

/** @param {any} [id] */
function headOf(id) {
  const book = slot(id);
  return { type: "qv-login-head@1", id, seq: book.seq || 0, issued: [...book.issued], spent: [...book.spent] };
}

/** @param {any} [verifier] */
export function issueChallenge(verifier) {
  if (verifier?.type !== "qv-verifier@1" || !Array.isArray(verifier.issued) || !Array.isArray(verifier.spent)) return fail("verifier refused");
  const challenge = bytesToHex(randomBytes(16));
  const ticket = hybridKeygen();
  const book = slot(verifier.id);
  book.issued.add(challenge);
  tickets.set(challenge, ticket.secretKey);
  const head = headOf(verifier.id);
  return { ok: true, challenge, ticketPk: b64(ticket.publicKey), verifier: { ...verifier, issued: [...book.issued] }, head };
}

/** @param {any} [left] @param {any} [right] */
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

export const ISSUER_PURPOSE = "credential-issuer";

export function createIssuer() {
  return createSigner(ISSUER_PURPOSE);
}

/** The holder makes its own key on its own device. Only the public half goes to the issuer. */
export function createHolder() {
  const keys = ml_dsa87.keygen();
  return { publicKey: b64(keys.publicKey), secretKey: b64(keys.secretKey) };
}

/** @param {any} [salt] @param {any} [key] @param {any} [value] */
function disclosureOf(salt, key, value) {
  return b64urlText(JSON.stringify([salt, key, value]));
}

/** @param {any} [claims] @param {any} [holderPublicKey] */
export function issueCredential(claims, holderPublicKey, issuer = createIssuer()) {
  if (typeof holderPublicKey !== "string" || holderPublicKey.length < 100) return fail("holder key required");
  let holderKey;
  try {
    holderKey = unb64(holderPublicKey);
  } catch {
    return fail("holder key required");
  }
  const entries = Object.entries(claims || {}).filter(([key, value]) => typeof key === "string" && typeof value === "string" && key.length > 0 && key.length < 40 && value.length > 0 && value.length < 80);
  if (entries.length < 2 || entries.length > 8) return fail("credential refused");
  entries.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const salts = entries.map(() => bytesToHex(randomBytes(16)));
  const leaves = entries.map(([key, value], index) => leafHash(key, value, salts[index]));
  const tree = buildTree(leaves);
  const statement = {
    type: "qv-id@1",
    environment: "synthetic",
    root: tree.root,
    claimCount: entries.length,
    holder: fingerprint(holderKey),
    merkle: "SHA-512-sorted-pair",
    maySpend: false,
    curve: "none",
    liveTopic: false,
    limits: ["local authorization code", "selective-disclosure token signed with ML-DSA-87", "not a public issuer", "no encrypted computation", "a saved head file does not hold the ticket key"],
  };
  const { dsa, slh } = issuer;
  const bytes = signedBytes(statement);
  // The issuer signs the selective-disclosure token once, over every claim digest. The holder later
  // reveals a subset of disclosures and cannot mint a new token: no issuer key ever leaves the issuer.
  const disclosures = entries.map(([key, value], index) => disclosureOf(salts[index], key, value));
  const digests = disclosures.map((item) => b64urlBytes(sha256(te.encode(item)))).sort();
  const header = b64urlText(JSON.stringify({ alg: "ML-DSA-87", typ: "qv-sdjwt@1" }));
  const payload = b64urlText(canonical({ _sd: digests, _sd_alg: "sha-256", root: tree.root, cnf: statement.holder }));
  const input = `${header}.${payload}`;
  const sdJwt = `${input}.${b64urlBytes(ml_dsa87.sign(te.encode(input), dsa.secretKey))}`;
  const credential = {
    type: "qv-id@1",
    statement,
    claims: Object.fromEntries(entries),
    salts,
    proofs: tree.proofs,
    holderPublic: holderPublicKey,
    sdJwt,
    signatures: {
      mlDsa87: { algorithm: "ML-DSA-87", publicKey: b64(dsa.publicKey), value: b64(ml_dsa87.sign(bytes, dsa.secretKey)) },
      slhDsa: { algorithm: "SLH-DSA-SHA2-256f", publicKey: b64(slh.publicKey), value: b64(slh_dsa_sha2_256f.sign(bytes, slh.secretKey)) },
    },
  };
  return { ok: true, credential, trust: issuer.trust, detail: "Credential issued. The holder key is not the issuer key." };
}

/** @param {any} [credential] @param {any} [trust] */
function verifyCredential(credential, trust) {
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
  if (!pinnedDual(trust, ISSUER_PURPOSE, credential.signatures)) return fail("issuer is not pinned in your trust root");
  if (fingerprint(unb64(credential.holderPublic)) !== statement.holder) return fail("credential refused");
  return { ok: true };
}

/** @param {any} [text] */
function b64urlText(text) {
  return btoa(text).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}

/** @param {any} [bytes] */
function b64urlBytes(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return b64urlText(text);
}

/** @param {any} [value] */
function unb64url(value) {
  const pad = value.length % 4 === 0 ? "" : "=".repeat(4 - (value.length % 4));
  const text = atob(value.replaceAll("-", "+").replaceAll("_", "/") + pad);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i);
  return out;
}

/** @param {any} [credential] @param {any} [disclosed] */
function sdCompact(credential, disclosed) {
  const disclosures = disclosed.map(/** @param {any} [item] */ (item) => disclosureOf(item.salt, item.key, item.value));
  return `${credential.sdJwt}~${disclosures.join("~")}`;
}

/** @param {any} [compact] @param {any} [publicKey] @param {any} [root] @param {any} [holder] */
function readSd(compact, publicKey, root, holder) {
  if (typeof compact !== "string" || !compact.includes("~")) return null;
  const parts = compact.split("~");
  const pieces = parts[0].split(".");
  if (pieces.length !== 3) return null;
  let signed = false;
  try {
    signed = ml_dsa87.verify(unb64url(pieces[2]), te.encode(`${pieces[0]}.${pieces[1]}`), publicKey);
  } catch {
    return null;
  }
  if (!signed) return null;
  let body;
  try {
    body = JSON.parse(new TextDecoder().decode(unb64url(pieces[1])));
  } catch {
    return null;
  }
  if (!Array.isArray(body?._sd) || body._sd_alg !== "sha-256" || body.root !== root || body.cnf !== holder) return null;
  const disclosed = [];
  for (const disc of parts.slice(1)) {
    if (!disc) return null;
    const digest = b64urlBytes(sha256(te.encode(disc)));
    if (!body._sd.includes(digest)) return null;
    let parsed;
    try {
      parsed = JSON.parse(new TextDecoder().decode(unb64url(disc)));
    } catch {
      return null;
    }
    if (!Array.isArray(parsed) || parsed.length !== 3) return null;
    disclosed.push({ salt: parsed[0], key: parsed[1], value: parsed[2] });
  }
  return disclosed.length > 0 ? disclosed : null;
}

const tx = new TextEncoder();
const b64url = /** @param {any} [bytes] */ (bytes) => b64urlBytes(bytes);

/** RFC 7636 S256: a fresh code verifier and its challenge. */
export function pkcePair() {
  const codeVerifier = b64url(randomBytes(32));
  return { codeVerifier, codeChallenge: b64url(sha256(tx.encode(codeVerifier))), method: "S256" };
}

/**
 * Issue a one-time authorization code bound to a client id and an S256 PKCE challenge.
 * @param {{ clientId?: string, codeChallenge?: string, method?: string }} client
 * @param {any} verifier
 * @param {any} challenge
 */
export function issueAuthCode(verifier, challenge, client) {
  if (verifier?.type !== "qv-verifier@1" || typeof challenge !== "string") return fail("code refused");
  if (typeof client?.clientId !== "string" || client.clientId.length < 3) return fail("client id required");
  if ((client.method ?? "S256") !== "S256" || typeof client.codeChallenge !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(client.codeChallenge)) return fail("S256 code challenge required");
  const code = bytesToHex(randomBytes(16));
  codes.set(code, { verifierId: verifier.id, challenge, clientId: client.clientId, codeChallenge: client.codeChallenge });
  return { ok: true, code, detail: "Authorization code bound to one client and one PKCE challenge. It is not in the head file." };
}

export function parkCodes() {
  const saved = new Map(codes);
  codes.clear();
  return () => {
    for (const [key, value] of saved) if (!codes.has(key)) codes.set(key, value);
    saved.clear();
  };
}

/**
 * Redeem a code once. The code is burned on the first attempt, right or wrong.
 * @param {{ clientId?: string, codeVerifier?: string }} [proof]
 * @param {any} code
 * @param {any} verifier
 */
export function redeemAuthCode(code, verifier, proof) {
  if (typeof code !== "string" || verifier?.type !== "qv-verifier@1") return fail("code refused");
  const row = codes.get(code);
  if (!row || row.verifierId !== verifier.id) return fail("code is not in this process");
  codes.delete(code);
  if (proof?.clientId !== row.clientId) return fail("client refused");
  if (typeof proof?.codeVerifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(proof.codeVerifier) || b64url(sha256(tx.encode(proof.codeVerifier))) !== row.codeChallenge) return fail("PKCE check refused");
  return { ok: true, challenge: row.challenge, clientId: row.clientId, verifierId: row.verifierId, detail: "Code redeemed once." };
}

export const ID_TOKEN_PURPOSE = "oidc-issuer";

/** A local sign-in issuer whose ML-DSA-87 ID-token key is pinned in its own trust root. */
export function createIdIssuer() {
  const signer = createSigner(ID_TOKEN_PURPOSE);
  const kid = bytesToHex(sha256(signer.dsa.publicKey)).slice(0, 16);
  return { signer, kid, trust: signer.trust, jwks: { keys: [{ kty: "AKP", alg: "ML-DSA-87", use: "sig", kid, pub: b64url(signer.dsa.publicKey) }] } };
}

/** Compact JWS with alg ML-DSA-87. * @param {any} [issuer]
 * @param {any} [claims]
 */
export function signIdToken(issuer, claims) {
  const header = b64url(tx.encode(JSON.stringify({ alg: "ML-DSA-87", typ: "JWT", kid: issuer.kid })));
  const payload = b64url(tx.encode(JSON.stringify(claims)));
  const input = `${header}.${payload}`;
  return `${input}.${b64url(ml_dsa87.sign(tx.encode(input), issuer.signer.dsa.secretKey))}`;
}

/**
 * Check an ID token against a JWKS whose key is pinned in `trust`, plus issuer, audience, and time.
 * @param {{ iss: string, aud: string, now?: number }} expect
 * @param {any} token
 * @param {any} jwks
 * @param {any} trust
 */
export function verifyIdToken(token, jwks, trust, expect) {
  if (typeof token !== "string") return fail("id token refused");
  const parts = token.split(".");
  if (parts.length !== 3) return fail("id token refused");
  let header;
  let claims;
  try {
    header = JSON.parse(new TextDecoder().decode(unb64url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(unb64url(parts[1])));
  } catch {
    return fail("id token refused");
  }
  if (header?.alg !== "ML-DSA-87") return fail("id token algorithm refused");
  const jwk = jwks?.keys?.find(/** @param {any} [key] */ (key) => key.kid === header.kid && key.alg === "ML-DSA-87" && key.kty === "AKP");
  if (!jwk) return fail("id token key not found");
  let pk;
  try {
    pk = unb64url(jwk.pub);
  } catch {
    return fail("id token key not found");
  }
  if (!isPinned(trust, `${ID_TOKEN_PURPOSE}/ML-DSA-87`, pk)) return fail("id token key is not pinned in your trust root");
  let signed = false;
  try {
    signed = ml_dsa87.verify(unb64url(parts[2]), tx.encode(`${parts[0]}.${parts[1]}`), pk);
  } catch {
    signed = false;
  }
  if (!signed) return fail("id token signature refused");
  const now = Math.floor((expect?.now ?? Date.now()) / 1000);
  if (claims.iss !== expect?.iss || claims.aud !== expect?.aud) return fail("id token issuer or audience refused");
  if (!Number.isInteger(claims.exp) || claims.exp < now || !Number.isInteger(claims.iat) || claims.iat > now + 60) return fail("id token expired");
  return { ok: true, claims };
}

/**
 * @param {{ credential: any, holderSecret: string }} wallet the holder's credential plus the key it made itself
 * @param {any} [fields]
 * @param {any} [challenge]
 * @param {any} [verifierId]
 * @param {any} [iat]
 * @param {any} [ticketPk]
 * @param {any} [trust]
 */
export function present(wallet, fields, challenge, verifierId, iat, ticketPk, trust) {
  const credential = wallet?.credential;
  if (typeof wallet?.holderSecret !== "string" || typeof credential?.sdJwt !== "string") return fail("presentation refused");
  const verdict = verifyCredential(credential, trust);
  if (!verdict.ok) return verdict;
  if (!Array.isArray(fields) || fields.length < 1 || typeof challenge !== "string" || typeof verifierId !== "string" || !Number.isInteger(iat) || typeof ticketPk !== "string") return fail("presentation refused");
  const disclosed = [];
  for (const key of fields) {
    const index = Object.keys(credential.claims).sort().indexOf(key);
    if (index < 0 || credential.claims[key] == null) return fail("presentation refused");
    disclosed.push({ key, value: credential.claims[key], salt: credential.salts[index], proof: credential.proofs[index] });
  }
  let kem;
  let sealNonce;
  let cipher;
  try {
    const enc = hybridEncapsulate(unb64(ticketPk));
    sealNonce = randomBytes(12);
    const aad = te.encode(`qv-present@1|${challenge}|${verifierId}`);
    const compact = sdCompact(credential, disclosed);
    const sealed = JSON.stringify({ compact, proofs: disclosed.map((item) => item.proof) });
    kem = b64(enc.cipherText);
    cipher = b64(gcm(enc.sharedSecret, sealNonce, aad).encrypt(te.encode(sealed)));
    sealNonce = b64(sealNonce);
  } catch {
    return fail("presentation refused");
  }
  const body = {
    type: "qv-present@1",
    root: credential.statement.root,
    verifierId,
    challenge,
    iat,
    exp: iat + MAX_LIFE,
    nonce: bytesToHex(randomBytes(16)),
    kem,
    sealNonce,
    cipher,
    holder: credential.holderPublic,
  };
  const presentation = { ...body, credential: publicCredential(credential), value: b64(ml_dsa87.sign(te.encode(canonical(body)), unb64(wallet.holderSecret))) };
  const text = JSON.stringify(presentation);
  const leaked = Object.values(credential.claims).some((value) => text.includes(value));
  if (leaked || text.includes(wallet.holderSecret)) return fail("presentation leaked a claim");
  return { ok: true, presentation, detail: "Disclosed claims are sealed to the ticket key. The head file does not hold that key." };
}

/** @param {any} [credential] */
function publicCredential(credential) {
  return { type: credential.type, statement: credential.statement, holderPublic: credential.holderPublic, signatures: credential.signatures };
}

/** @param {any} [verifier] @param {any} [presentation] @param {any} [now] @param {any} [head] @param {any} [trust] */
export function acceptPresentation(verifier, presentation, now, head, trust) {
  if (verifier?.type !== "qv-verifier@1" || !presentation || presentation.type !== "qv-present@1") return fail("login refused");
  if (presentation.verifierId !== verifier.id) return fail("wrong verifier");
  if (!Number.isInteger(presentation.iat) || !Number.isInteger(presentation.exp) || !Number.isInteger(now)) return fail("stale login");
  if (presentation.exp - presentation.iat !== MAX_LIFE || now < presentation.iat || now > presentation.exp) return fail("stale login");
  if (head?.type !== "qv-login-head@1" || head.id !== verifier.id || !Array.isArray(head.issued) || !Array.isArray(head.spent)) return fail("head file required");
  if (!head.issued.includes(presentation.challenge)) return fail("challenge was not issued here");
  if (head.spent.includes(presentation.nonce)) return fail("login replay refused");
  const ticket = tickets.get(presentation.challenge);
  if (!ticket) return fail("ticket is not in this process");
  const credential = presentation.credential;
  const signed = verifyCredential(credential, trust);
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
    kem: presentation.kem,
    sealNonce: presentation.sealNonce,
    cipher: presentation.cipher,
    holder: presentation.holder,
  };
  let holderOk = false;
  try {
    holderOk = ml_dsa87.verify(unb64(presentation.value), te.encode(canonical(body)), unb64(presentation.holder));
  } catch {
    holderOk = false;
  }
  if (!holderOk) return fail("login refused");
  let disclosed;
  try {
    const shared = hybridDecapsulate(unb64(presentation.kem), ticket);
    const aad = te.encode(`qv-present@1|${presentation.challenge}|${presentation.verifierId}`);
    const sealed = JSON.parse(new TextDecoder().decode(gcm(shared, unb64(presentation.sealNonce), aad).decrypt(unb64(presentation.cipher))));
    const opened = readSd(sealed.compact, unb64(credential.signatures.mlDsa87.publicKey), presentation.root, credential.statement.holder);
    if (!opened || !Array.isArray(sealed.proofs) || sealed.proofs.length !== opened.length) return fail("login refused");
    disclosed = opened.map((item, index) => ({ ...item, proof: sealed.proofs[index] }));
  } catch {
    return fail("ticket is not in this process");
  }
  if (!Array.isArray(disclosed) || disclosed.length < 1) return fail("login refused");
  for (const item of disclosed) {
    if (!item || typeof item.key !== "string" || typeof item.value !== "string" || typeof item.salt !== "string") return fail("login refused");
    if (!walk(leafHash(item.key, item.value, item.salt), item.proof, presentation.root)) return fail("login refused");
  }
  ticket.fill(0);
  tickets.delete(presentation.challenge);
  const book = slot(verifier.id);
  book.spent.add(presentation.nonce);
  book.seq = (head.seq || 0) + 1;
  const nextHead = headOf(verifier.id);
  return {
    ok: true,
    claims: Object.fromEntries(disclosed.map((item) => [item.key, item.value])),
    verifier: { ...verifier, spent: [...new Set([...verifier.spent, ...nextHead.spent])] },
    head: nextHead,
    detail: "Login accepted.",
  };
}

export async function rehearseIdentity(now = 1_700_000_000_000) {
  const started = Date.now();
  const holder = createHolder();
  const issued = issueCredential({ handle: "hidden-handle", desk: "recovery-desk" }, holder.publicKey);
  const wallet = { credential: issued.ok ? issued.credential : null, holderSecret: holder.secretKey };
  const madeA = createVerifier("verifier-a");
  const madeB = createVerifier("verifier-b");
  if (!issued.ok || !madeA.ok || !madeB.ok) return { ok: false, steps: [{ id: "issue", ok: false, detail: "credential refused" }], ms: 0, status: "Identity failed." };
  const challenged = issueChallenge(madeA.verifier);
  const other = issueChallenge(madeB.verifier);
  const shown = challenged.ok ? present(wallet, ["desk"], challenged.challenge, madeA.verifier.id, now, challenged.ticketPk, issued.trust) : fail("presentation refused");
  const priorHead = challenged.ok ? JSON.parse(JSON.stringify(challenged.head)) : null;
  const away = shown.ok ? parkTickets() : () => {};
  const remote = shown.ok ? acceptPresentation(challenged.verifier, shown.presentation, now + 1000, priorHead, issued.trust) : fail("ticket is not in this process");
  away();
  const accepted = shown.ok && other.ok && remote.ok === false ? acceptPresentation(challenged.verifier, shown.presentation, now + 1000, challenged.head, issued.trust) : fail("login refused");
  const wrong = shown.ok ? acceptPresentation(other.verifier, shown.presentation, now + 1000, other.head, issued.trust) : fail("wrong verifier");
  const replay = accepted.ok ? acceptPresentation(accepted.verifier, shown.presentation, now + 1000, accepted.head, issued.trust) : fail("login replay refused");
  const staleCopy = challenged.ok ? JSON.parse(JSON.stringify(challenged.verifier)) : null;
  const clone = shown.ok && staleCopy ? acceptPresentation(staleCopy, shown.presentation, now + 1000, undefined, issued.trust) : fail("login refused");
  const loaded = shown.ok && staleCopy && accepted.ok ? acceptPresentation(staleCopy, shown.presentation, now + 1000, accepted.head, issued.trust) : fail("login replay refused");
  const oldHead = shown.ok && staleCopy && priorHead ? acceptPresentation(staleCopy, shown.presentation, now + 1000, priorHead, issued.trust) : fail("login refused");
  const expired = shown.ok && staleCopy ? acceptPresentation(JSON.parse(JSON.stringify(staleCopy)), shown.presentation, now + MAX_LIFE + 1, priorHead, issued.trust) : fail("stale login");
  const merged = accepted.ok ? mergeVerifiers(staleCopy, accepted.verifier) : fail("verifier refused");
  const afterMerge = merged.ok && shown.ok ? acceptPresentation(merged.verifier, shown.presentation, now + 1000, accepted.head, issued.trust) : fail("login replay refused");
  const pkce = pkcePair();
  const client = { clientId: "qv-local-client", codeChallenge: pkce.codeChallenge };
  const proof = { clientId: "qv-local-client", codeVerifier: pkce.codeVerifier };
  const noPkce = challenged.ok ? issueAuthCode(madeA.verifier, challenged.challenge, { clientId: "qv-local-client" }) : fail("S256 code challenge required");
  const coded = challenged.ok ? issueAuthCode(madeA.verifier, challenged.challenge, client) : fail("code refused");
  const codeAway = coded.ok ? parkCodes() : () => {};
  const codeRemote = coded.ok ? redeemAuthCode(coded.code, madeA.verifier, proof) : fail("code is not in this process");
  codeAway();
  const codeOnce = coded.ok && codeRemote.ok === false ? redeemAuthCode(coded.code, madeA.verifier, proof) : fail("code refused");
  const codeAgain = codeOnce.ok ? redeemAuthCode(coded.code, madeA.verifier, proof) : fail("code refused");
  const stolen = challenged.ok ? issueAuthCode(madeA.verifier, challenged.challenge, client) : fail("code refused");
  const stolenTry = stolen.ok ? redeemAuthCode(stolen.code, madeA.verifier, { clientId: "qv-local-client", codeVerifier: pkcePair().codeVerifier }) : fail("PKCE check refused");
  const stolenRetry = stolen.ok ? redeemAuthCode(stolen.code, madeA.verifier, proof) : fail("code is not in this process");
  const otherClient = challenged.ok ? issueAuthCode(madeA.verifier, challenged.challenge, client) : fail("code refused");
  const otherTry = otherClient.ok ? redeemAuthCode(otherClient.code, madeA.verifier, { clientId: "someone-else", codeVerifier: pkce.codeVerifier }) : fail("client refused");
  const idIssuer = createIdIssuer();
  const idToken = signIdToken(idIssuer, { iss: "http://127.0.0.1", aud: "qv-local-client", sub: madeA.verifier.id, iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 300 });
  const idOk = verifyIdToken(idToken, idIssuer.jwks, idIssuer.trust, { iss: "http://127.0.0.1", aud: "qv-local-client", now });
  const strangerIssuer = createIdIssuer();
  const idForged = verifyIdToken(signIdToken(strangerIssuer, { iss: "http://127.0.0.1", aud: "qv-local-client", sub: "x", iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 300 }), strangerIssuer.jwks, idIssuer.trust, { iss: "http://127.0.0.1", aud: "qv-local-client", now });
  const text = JSON.stringify(shown.ok ? shown.presentation : {});
  const headText = JSON.stringify(priorHead || {});
  const foreignShown = challenged.ok ? present(wallet, ["desk"], challenged.challenge, madeA.verifier.id, now, challenged.ticketPk, foreignTrust()) : fail("presentation refused");
  const steps = [
    { id: "unpinned-issuer-refused", ok: foreignShown.ok === false, detail: "An issuer not pinned in your trust root was refused." },
    { id: "hidden-claim", ok: shown.ok === true && !text.includes("hidden-handle") && !text.includes("recovery-desk") && !text.includes(holder.secretKey), detail: "Neither claim is in the presentation." },
    { id: "no-secret-in-credential", ok: !JSON.stringify(issued.credential).includes(holder.secretKey) && !/secret/i.test(Object.keys(issued.credential).join(",")), detail: "The holder made its own key. The credential carries no secret key, and no issuer key." },
    { id: "login-ok", ok: accepted.ok === true && accepted.claims.desk === "recovery-desk" && accepted.claims.handle == null, detail: "Login accepted." },
    { id: "wrong-verifier", ok: wrong.detail === "wrong verifier", detail: "Wrong verifier." },
    { id: "login-replay", ok: replay.detail === "login replay refused", detail: "Login replay refused." },
    { id: "stale-copy-inside-window", ok: clone.detail === "head file required", detail: "A verifier copy without the head file was refused." },
    { id: "loaded-head-refused", ok: loaded.detail === "login replay refused", detail: "The same copy refused the proof once it loaded the updated head." },
    { id: "saved-head", ok: remote.detail === "ticket is not in this process" && oldHead.detail === "ticket is not in this process" && !headText.includes("secret"), detail: "A saved head cannot read the claims. The ticket key is not in that file." },
    { id: "stale-copy-after-window", ok: expired.detail === "stale login", detail: "That copy refuses the proof after 60 seconds." },
    { id: "auth-code", ok: codeRemote.detail === "code is not in this process" && codeOnce.detail === "Code redeemed once." && codeAgain.detail === "code is not in this process", detail: "A saved code was refused until this process redeemed it once." },
    { id: "pkce-and-client", ok: noPkce.detail === "S256 code challenge required" && stolenTry.detail === "PKCE check refused" && stolenRetry.detail === "code is not in this process" && otherTry.detail === "client refused", detail: "A code needs an S256 challenge. A wrong code verifier or another client is refused, and the code is burned on that first try." },
    { id: "id-token-pinned", ok: idOk.ok === true && idForged.detail === "id token key is not pinned in your trust root", detail: "The ID token is signed with ML-DSA-87. A token from an issuer your trust root doesn't pin is refused." },
    { id: "merged-verifier", ok: merged.ok === true && afterMerge.detail === "login replay refused", detail: "Verifier files merged." },
  ];
  const ok = steps.every((step) => step.ok);
  const ms = Date.now() - started;
  return {
    ok,
    steps,
    ms,
    status: ok ? `Hidden claim stayed hidden. Wrong verifier. Saved head refused. Code redeemed once. Verifier files merged. ${ms} ms. Selective-disclosure token. Not a public issuer.` : `Identity failed. ${steps.filter((step) => !step.ok).map((step) => step.id).join(", ")}`,
  };
}
