import { dealCapsule, openCapsule, checkShareLine, decodeByte, encodeByte } from "../src/lib/continuity/capsule.mjs";
import { createAlias, publishAlias, mergeAliasCards, sendMail, receiveMail, syncMailbox } from "../src/lib/continuity/post.mjs";
import { issueCredential, createVerifier, issueChallenge, present, acceptPresentation } from "../src/lib/continuity/identity.mjs";
import { spray, collect } from "../src/lib/continuity/fountain.mjs";
import { sha384 } from "@noble/hashes/sha2.js";
const eq = (a, b) => a && b && a.length === b.length && a.every((x, i) => x === b[i]);
const out = {};
// ---- capsule
const secret = crypto.getRandomValues(new Uint8Array(32));
const real = await dealCapsule(secret);
const evil = await dealCapsule(new Uint8Array(32).fill(7)); // attacker deals own capsule, signs with own keys
const sub = await openCapsule([evil.lines[0], evil.lines[1], evil.lines[3], evil.lines[4]], evil.pack);
out.capsule_attacker_pack_accepted = sub.ok && sub.secret.every((b) => b === 7);
// group-label swap: relabel g1 m1 line as g2 m1 (labels are outside the checksum and the signed hash)
const relabeled = real.lines[0].replace(/^qvcap2 g1 m1/, "qvcap2 g2 m1");
const swap = await openCapsule([relabeled, real.lines[4], real.lines[6], real.lines[7]], real.pack); // "g2m1"(really g1m1) + g2m2 , g3m1 + g3m2
out.capsule_label_swap = { ok: swap.ok, secretCorrect: swap.ok ? eq(swap.secret, secret) : null, detail: swap.detail };
// checksum: change high bits of the first consonant (index +4) => word parity unchanged
let undetectedWords = 0, total = 0;
for (let b = 0; b < 256; b++) { const w = encodeByte(b); const C1 = "bcdfghjklmnprstv"; const i = C1.indexOf(w[0]); const w2 = C1[(i + 4) % 16] + w.slice(1); total++; if (decodeByte(w2) !== null) undetectedWords++; }
out.checksum_word_highbit_flip_undetected = `${undetectedWords}/${total} words`;
let lineMiss = 0; const N = 2000;
for (let t = 0; t < N; t++) { const parts = real.lines[t % 9].split(" "); const k = 3 + (t % (parts.length - 4)); const C1 = "bcdfghjklmnprstv"; const w = parts[k]; parts[k] = C1[(C1.indexOf(w[0]) + 4 + 4 * (t % 3)) % 16] + w.slice(1); if (checkShareLine(parts.join(" ")).ok) lineMiss++; }
out.checksum_line_single_highbit_typo_accepted = `${lineMiss}/${N}`;
// ---- post
const victim = createAlias("victim"); const attacker = createAlias("attacker"); const alice = createAlias("alice");
const vCard = publishAlias(victim.alias).card;
const fakeRetired = { type: "qv-alias-card@1", label: "victim", id: vCard.id, boxPk: vCard.boxPk, signPk: vCard.signPk, state: "retired" }; // unsigned
const book = mergeAliasCards([vCard], [fakeRetired]);
out.post_unsigned_retire_card_wins = book.ok && book.cards[0].state === "retired" && sendMail(alice.alias, book.cards[0], "hi", "body").detail === "alias refused";
const mitmCard = { ...publishAlias(attacker.alias).card, id: vCard.id, label: "victim" }; // victim's id, attacker's key
const book2 = mergeAliasCards([], [mitmCard]);
const sent = sendMail(alice.alias, book2.cards[0], "for victim", "secret body");
const attackerAliasWithVictimId = { ...attacker.alias, id: vCard.id };
out.post_card_id_not_bound_to_key_mitm = sent.ok && receiveMail(attackerAliasWithVictimId, sent.letter).body === "secret body";
const spoof = sendMail({ ...attacker.alias, id: publishAlias(alice.alias).card.id }, vCard, "from alice", "trust me");
out.post_spoofed_from_accepted_in_sync = syncMailbox([spoof.letter], []).ok === true && receiveMail(victim.alias, spoof.letter).ok === true;
// ---- identity
const selfIssued = issueCredential({ role: "admin", desk: "anything" }); // attacker issues own credential
const V = createVerifier("bank-login").verifier; const ch = issueChallenge(V);
const p = present(selfIssued.credential, ["role"], ch.challenge, "bank-login", Date.now());
out.login_self_issued_credential_accepted = acceptPresentation(ch.verifier, p.presentation, Date.now() + 100).ok === true;
// a different party creates a verifier with the same id string
const legit = issueCredential({ role: "user-tier", desk: "front-desk-17" });
const A = createVerifier("shop-a").verifier; const chA = issueChallenge(A);
const pA = present(legit.credential, ["role"], chA.challenge, "shop-a", Date.now());
const first = acceptPresentation(chA.verifier, pA.presentation, Date.now() + 100);
const reset = createVerifier("shop-a"); // re-create same id in the same process resets the shared spent set
const replay = acceptPresentation({ ...chA.verifier }, pA.presentation, Date.now() + 200);
out.login_recreate_verifier_resets_spent_then_replay = { first: first.ok, replayAfterReset: replay.ok, detail: replay.detail };
// verifier clock: now is a caller argument
out.login_short_hidden_value_refused = present(issueCredential({ role: "user-tier", pin: "1" }).credential, ["role"], chA.challenge, "shop-a", Date.now()).detail;
// ---- fountain
const data = new TextEncoder().encode(real.lines[0]);
const s = spray(data); const parity = s.droplets.slice(s.k);
const d0 = { ...parity[0] }; const raw = Uint8Array.from(atob(d0.data), (c) => c.charCodeAt(0)); raw[5] ^= 0x40;
const bad = { ...d0, data: btoa(String.fromCharCode(...raw)) };
let accepted = 0; const T = 3000;
for (let t = 0; t < T; t++) { const r = Uint8Array.from(atob(parity[t % parity.length].data), (c) => c.charCodeAt(0)); r[t % 32] ^= 1 + (t % 255); const x = { ...parity[t % parity.length], data: btoa(String.fromCharCode(...r)) }; if (sha384(new Uint8Array([...Uint8Array.from(atob(x.coeff), c => c.charCodeAt(0)), ...r]))[0] === x.check) accepted++; }
out.fountain_random_byte_damage_passes_check = `${accepted}/${T}`;
const fixed = { ...bad, check: sha384(new Uint8Array([...Uint8Array.from(atob(bad.coeff), (c) => c.charCodeAt(0)), ...raw]))[0] };
const col = collect([fixed, ...parity.slice(1)]);
out.fountain_recomputed_check_wrong_bytes_ok = { ok: col.ok, sameAsLine: col.ok ? new TextDecoder().decode(col.bytes) === real.lines[0] : null, capsuleLineCheck: col.ok ? checkShareLine(new TextDecoder().decode(col.bytes)).ok : null };
console.log(JSON.stringify(out, null, 1));
