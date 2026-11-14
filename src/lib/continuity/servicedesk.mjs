/**
 * qv-service-desk@1
 * The remaining commercial jobs, without their protocols.
 * Hold check: a helper proves the share is still there. The answer is not the share.
 * Reshare: a new pack keeps the note and kills the old strip.
 * One frame: the paper plus a pack id, short enough for one code.
 * Alias drop: a fresh ML-KEM-1024 + P-384 + X25519 wrap, padded to one size, then retired.
 * Agent permit: can be carried, cannot read, cannot spend.
 * Not a mailbox, calendar, hosted alias, identity login, or payment. Not vault@2.
 */
import { gcm } from "@noble/ciphers/aes.js";
import { sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { cutSlipTicket, dealSlipDesk, openSlipDesk, parseStrip, possessedStripKey } from "./slipdesk.mjs";
import { hybridDecapsulate, hybridEncapsulate, hybridKeygen } from "./hybrid3.mjs";

export const SERVICE_TYPE = "qv-service-desk@1";
const BUCKET = 256;
const te = new TextEncoder();
const td = new TextDecoder();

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

/**
 * A refusal. Typed loosely so callers can read fields of the success shape after checking ok.
 * @param {string} detail
 * @returns {any}
 */
function fail(detail) {
  return { ok: false, detail };
}

/** @param {any} [publicKey] */
function fingerprint(publicKey) {
  return `sha512:${bytesToHex(sha512(publicKey))}`;
}

/** @param {any} [challenge] @param {any} [stripKey] */
function holdDigest(challenge, stripKey) {
  return bytesToHex(sha512(te.encode(`qv-service-desk@1\nhold\n${challenge}\n${bytesToHex(stripKey)}`)));
}

/** @param {any} [pack] @param {any} [index] @param {any} [secretKeyB64] @param {any} [challenge] @param {any} [trust] */
export function answerHold(pack, index, secretKeyB64, challenge, trust) {
  if (!/^[0-9a-f]{32}$/.test(challenge)) return fail("hold check refused");
  const possessed = possessedStripKey(pack, index, secretKeyB64, trust);
  if (!possessed.ok) return fail("hold check refused");
  const answer = { type: "qv-hold@1", index, challenge, answer: holdDigest(challenge, possessed.stripKey) };
  if (JSON.stringify(answer).includes("secretKey")) return fail("hold check refused");
  return { ok: true, answer, detail: "Hold answer covers the challenge only." };
}

/** @param {any} [stripText] @param {any} [challenge] @param {any} [answer] */
export function checkHold(stripText, challenge, answer) {
  const parsed = parseStrip(stripText);
  if (!parsed.ok || !answer || answer.type !== "qv-hold@1" || answer.challenge !== challenge) return fail("hold check refused");
  if (answer.answer !== holdDigest(challenge, parsed.stripKey)) return fail("hold check refused");
  return { ok: true, detail: "Hold check passed. The share was not returned." };
}

/** @param {any} [pack] @param {any} [stripText] */
export function oneFrame(pack, stripText) {
  const parsed = parseStrip(stripText);
  if (!parsed.ok || !/^[0-9a-f]{128}$/.test(pack?.statement?.root ?? "")) return fail("frame refused");
  const body = stripText.trim().toLowerCase().replace(/^qv1-/, "");
  const frame = `qv2-${pack.statement.root.slice(0, 32)}-${body}`;
  if (frame.length > 120) return fail("frame is too long for one code");
  return { ok: true, frame, detail: `One frame, ${frame.length} characters. Not an animated code.` };
}

/** @param {any} [frame] @param {any} [pack] */
export function readFrame(frame, pack) {
  if (typeof frame !== "string" || !frame.startsWith("qv2-") || frame.length < 40) return fail("frame refused");
  const id = frame.slice(4, 36);
  if (pack?.statement?.root?.slice(0, 32) !== id) return fail("frame does not match this pack");
  const parsed = parseStrip(`qv1-${frame.slice(37)}`);
  if (!parsed.ok) return fail("frame refused");
  return { ok: true, index: parsed.index, detail: "Frame matches this pack." };
}

export function mintAlias() {
  const keys = hybridKeygen();
  return { id: fingerprint(keys.publicKey), publicKey: b64(keys.publicKey), secretKey: b64(keys.secretKey), live: true };
}

/** @param {any} [alias] */
export function retireAlias(alias) {
  return { id: alias.id, publicKey: alias.publicKey, live: false };
}

/** @param {any} [alias] @param {any} [message] */
export function sealAlias(alias, message) {
  if (!alias?.live || !alias.publicKey) return fail("alias retired");
  if (typeof message !== "string" || message.length < 1 || message.length > 240) return fail("message length");
  const encoded = te.encode(message);
  if (encoded.length > BUCKET - 2) return fail("message length");
  const padded = new Uint8Array(BUCKET);
  padded.set(encoded);
  if (encoded.length < BUCKET - 2) padded.set(randomBytes(BUCKET - 2 - encoded.length), encoded.length);
  padded[BUCKET - 2] = encoded.length >> 8;
  padded[BUCKET - 1] = encoded.length & 255;
  const enc = hybridEncapsulate(unb64(alias.publicKey));
  const nonce = randomBytes(12);
  const cipher = gcm(enc.sharedSecret, nonce).encrypt(padded);
  const drop = { type: "qv-alias-drop@1", alias: alias.id, kem: b64(enc.cipherText), nonce: b64(nonce), cipher: b64(cipher) };
  const packed = JSON.stringify(drop);
  if (packed.includes("secretKey") || drop.kem === message || drop.cipher === message || drop.nonce === message) return fail("plaintext leaked into the drop");
  if (message.length >= 8 && packed.includes(message)) return fail("plaintext leaked into the drop");
  return { ok: true, drop, detail: "Fresh hybrid wrap. The ciphertext is one size." };
}

/** @param {any} [drop] @param {any} [secretKeyB64] */
export function openAlias(drop, secretKeyB64) {
  if (drop?.type !== "qv-alias-drop@1") return fail("not an alias drop");
  try {
    const padded = gcm(hybridDecapsulate(unb64(drop.kem), unb64(secretKeyB64)), unb64(drop.nonce)).decrypt(unb64(drop.cipher));
    if (padded.length !== BUCKET) return fail("wrong key refused");
    const length = (padded[BUCKET - 2] << 8) | padded[BUCKET - 1];
    if (length < 1 || length > 240) return fail("wrong key refused");
    return { ok: true, message: td.decode(padded.subarray(0, length)), detail: "Alias key opened the drop." };
  } catch {
    return fail("wrong key refused");
  }
}

/** @param {any} [pack] @param {any} [agentPublicKey] */
export function agentPermit(pack, agentPublicKey) {
  if (!/^[0-9a-f]{128}$/.test(pack?.statement?.root ?? "")) return fail("agent permit refused");
  const permit = {
    type: "qv-agent-permit@1",
    packRoot: pack.statement.root,
    agent: fingerprint(agentPublicKey),
    maySpend: false,
    mayRead: false,
  };
  return { ok: true, permit, detail: "An agent can carry this permit. It cannot open the note." };
}

/** @param {any} [permit] */
export function openAsAgent(permit) {
  if (!permit || permit.mayRead !== false || permit.maySpend !== false) return fail("agent permit refused");
  return fail("agent cannot open");
}

export async function rehearseServiceDesk() {
  const started = Date.now();
  const note = "Service desk note kappa-4. Not mail.";
  /** @type {any} */
  const steps = [];
  const push = /** @param {any} [id] @param {any} [ok] @param {any} [detail] */ (id, ok, detail) => steps.push({ id, ok: Boolean(ok), detail });
  const dealt = await dealSlipDesk(note);
  if (!dealt.ok) {
    push("deal", false, dealt.detail);
    return { ok: false, steps, ms: Date.now() - started, status: dealt.detail };
  }
  const claimant = hybridKeygen();
  const claimantKey = b64(claimant.publicKey);
  const challenge = bytesToHex(randomBytes(16));
  const held = answerHold(dealt.pack, 1, dealt.helpers[0].secretKey, challenge, dealt.trust);
  const checked = held.ok ? checkHold(dealt.strips[0].text, challenge, held.answer) : held;
  push("hold-passes", held.ok && checked.ok && !JSON.stringify(held.answer).includes(note), checked.detail ?? held.detail);
  const wrongHold = answerHold(dealt.pack, 1, dealt.helpers[1].secretKey, challenge, dealt.trust);
  push("hold-wrong-key", !wrongHold.ok && wrongHold.detail === "hold check refused", wrongHold.detail);
  const replay = checkHold(dealt.strips[0].text, bytesToHex(randomBytes(16)), held.answer);
  push("hold-replay", !replay.ok && replay.detail === "hold check refused", replay.detail);

  const again = await dealSlipDesk(note);
  const stale = again.ok
    ? await openSlipDesk(again.pack, { strips: dealt.strips.slice(0, 2).map(/** @param {any} [item] */ (item) => item.text), claimantPublicKey: claimantKey }, again.trust)
    : again;
  const fresh = again.ok
    ? await openSlipDesk(again.pack, { strips: again.strips.slice(0, 2).map(/** @param {any} [item] */ (item) => item.text), claimantPublicKey: claimantKey }, again.trust)
    : again;
  push("reshare-old-strip", again.ok && !stale.ok, stale.detail ?? "reshare missing");
  push("reshare-same-note", fresh.ok && fresh.note === note, fresh.ok ? "New strips open the same note." : fresh.detail);

  const framed = oneFrame(dealt.pack, dealt.strips[0].text);
  const read = framed.ok ? readFrame(framed.frame, dealt.pack) : framed;
  push("one-frame", framed.ok && read.ok && framed.frame.length <= 120, framed.detail ?? "frame missing");
  const flipped = framed.ok ? `qv2-${framed.frame.slice(4, 5) === "a" ? "b" : "a"}${framed.frame.slice(5)}` : "";
  const tamper = framed.ok ? readFrame(flipped, dealt.pack) : fail("frame missing");
  push("frame-tamper", !tamper.ok, tamper.detail);

  const alias = mintAlias();
  const short = sealAlias(alias, "short kappa");
  const longer = sealAlias(alias, "a longer alias drop kappa-7 with more words");
  const opened = short.ok ? openAlias(short.drop, alias.secretKey) : short;
  const foreign = short.ok ? openAlias(short.drop, b64(hybridKeygen().secretKey)) : fail("no drop");
  push("alias-open", opened.ok && opened.message === "short kappa", opened.detail ?? "alias missing");
  push("alias-wrong-key", !foreign.ok && foreign.detail === "wrong key refused", foreign.detail);
  push(
    "alias-length-hidden",
    short.ok && longer.ok && short.drop.cipher.length === longer.drop.cipher.length && !JSON.stringify(longer.drop).includes("kappa-7"),
    "Both drops are the same ciphertext size. The text is absent.",
  );
  const retired = sealAlias(retireAlias(alias), "after retire");
  push("alias-retired", !retired.ok && retired.detail === "alias retired" && !JSON.stringify(retireAlias(alias)).includes("secretKey"), retired.detail);

  const agent = agentPermit(dealt.pack, hybridKeygen().publicKey);
  const agentOpen = agent.ok ? openAsAgent(agent.permit) : agent;
  push("agent-cannot-open", agent.ok && !agentOpen.ok && agentOpen.detail === "agent cannot open" && !JSON.stringify(agent.permit).includes(note), agentOpen.detail ?? "permit missing");
  const ticket = cutSlipTicket(dealt.pack, 1, dealt.trust);
  push("claim-hides-note", ticket.ok && !JSON.stringify(ticket.ticket).includes(note), "Ticket names the helper. It is not an identity token.");

  const ok = steps.every(/** @param {any} [step] */ (step) => step.ok);
  const status = `Service desk. ${checked.ok ? "Hold check passed." : "Hold check failed."} One frame ${framed.ok ? framed.frame.length : 0} characters. Alias retired. Agent cannot open. Not a mailbox.`;
  return { ok, steps, ms: Date.now() - started, status };
}
