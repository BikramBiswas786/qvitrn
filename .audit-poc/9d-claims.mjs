import { claimantOpenFromPack, createClaimant, createGuardianIdentity, createOwnerPack, authorizeFromOwner, releaseFromIdentity } from "../src/lib/continuity/envelope.mjs";
import { createAlias, publishAlias, mergeAliasCards, sendMail, receiveMail, syncMailbox, signEvent, mergeCalendars, parkDevices } from "../src/lib/continuity/post.mjs";
import { deliverSmtp } from "../src/lib/continuity/smtp.mjs";
import { issueCredential, createVerifier, issueChallenge, present, acceptPresentation } from "../src/lib/continuity/identity.mjs";
import { dealCapsule, openCapsule } from "../src/lib/continuity/capsule.mjs";
const unb64 = (v) => Uint8Array.from(atob(v), (c) => c.charCodeAt(0));
const cp = (x) => JSON.parse(JSON.stringify(x));
const eq = (a, b) => a && b && a.length === b.length && a.every((x, i) => x === b[i]);
const o = {};
// --- witness
const made = [1, 2, 3].map((i) => createGuardianIdentity(i));
const owner = await createOwnerPack("witness-canary", made.map((m) => m.publicCard));
const cl = createClaimant(); const pk = unb64(cl.publicCard.publicKeyB64); const sk = unb64(cl.secretKeyB64);
const auth = authorizeFromOwner(owner.ownerSigning, owner.publicPack, pk);
const rel = [releaseFromIdentity(made[0].identity, owner.publicPack, pk, auth.auth), releaseFromIdentity(made[1].identity, owner.publicPack, pk, auth.auth)];
const P = cp(owner.publicPack.publicPack ?? owner.publicPack);
const pad = cp(owner.epochPad), bea = cp(owner.epochBeacon), wit = cp(owner.epochWitness);
o.W_pad_beacon = (await claimantOpenFromPack(cp(P), rel, sk, undefined, pad, bea)).detail;
o.W_pad_witness = (await claimantOpenFromPack(cp(P), rel, sk, undefined, pad, undefined, wit)).detail;
o.W_beacon_witness = (await claimantOpenFromPack(cp(P), rel, sk, undefined, undefined, bea, wit)).detail;
const all3 = await claimantOpenFromPack(cp(P), rel, sk, undefined, pad, bea, wit);
o.W_all_three = all3.ok ? all3.plaintext : all3.detail;
o.W_all_three_from_2of3_shares = (await claimantOpenFromPack(cp(P), rel, sk, undefined, owner.padShares.slice(1), owner.beaconShares.slice(1), owner.witnessShares.slice(1))).ok;
o.W_one_witness_share = (await claimantOpenFromPack(cp(P), rel, sk, undefined, pad, bea, [owner.witnessShares[0]])).detail;
// --- SMTP-style delivery
const ada = createAlias("ada-desk"), bo = createAlias("bo-desk"), eve = createAlias("eve-desk");
const boCard = publishAlias(bo.alias).card, adaCard = publishAlias(ada.alias).card;
const sent = sendMail(ada.alias, boCard, "quantum-note", "body-one");
const smtp = (lines) => deliverSmtp(lines, [boCard]);
const full = ["EHLO x", `MAIL FROM:<${ada.alias.id}@q>`, `RCPT TO:<${bo.alias.id}@q>`, "DATA", JSON.stringify(sent.letter), ".", "QUIT"];
o.S_full_dialogue = smtp(full).ok;
o.S_skip_ehlo = smtp(full.slice(1)).detail;
o.S_skip_quit = smtp(full.slice(0, -1)).detail;
o.S_skip_mail_from = smtp([full[0], ...full.slice(2)]).detail;
o.S_from_is_unauthenticated = smtp(["EHLO x", "MAIL FROM:<ceo@bank.example>", `RCPT TO:<${bo.alias.id}@q>`, "DATA", JSON.stringify(sent.letter), ".", "QUIT"]).ok;
o.S_receive_bypasses_dialogue = receiveMail(bo.alias, sent.letter, adaCard, bo.inbox).ok; // receiveMail never checks a delivery
// device key
const restore = parkDevices();
o.D_files_without_device = receiveMail(cp(bo.alias), sent.letter, adaCard, cp(bo.inbox)).detail;
restore();
o.D_same_process_after_restore = receiveMail(cp(bo.alias), sent.letter, adaCard, cp(bo.inbox)).ok;
// older open findings
const fakeRetired = { ...boCard, state: "retired" };
o.F2_unsigned_retire_card_wins = mergeAliasCards([boCard], [fakeRetired]).cards[0].state === "retired";
const eveCard = publishAlias(eve.alias).card;
const mitm = { ...eveCard, id: boCard.id, label: "bo-desk" };
const s3 = sendMail(ada.alias, mitm, "for-bo-only", "secret body");
o.F3_card_id_not_bound_mitm = s3.ok && receiveMail({ ...eve.alias, id: boCard.id }, s3.letter, undefined, { ...eve.inbox, id: boCard.id }).detail;
const spoof = sendMail({ ...eve.alias, id: adaCard.id }, boCard, "from-ada-really", "trust me");
o.F4_spoofed_sender_no_card = receiveMail(bo.alias, spoof.letter, undefined, bo.inbox).ok;
const ev = signEvent({ ...eve.alias, id: adaCard.id }, "2026-11-20T09:00:00.000Z", 30);
o.F5_calendar_organizer_spoof = mergeCalendars([ev.event], []).ok;
// --- login
const now = Date.now();
const self = issueCredential({ role: "admin-tier", desk: "anything-goes" });
const V = createVerifier("bank-login").verifier; const ch = issueChallenge(V);
const p = present(self.credential, ["role"], ch.challenge, "bank-login", now, ch.ticketPk);
o.F6_self_issued_accepted = acceptPresentation(ch.verifier, p.presentation, now + 50, ch.head).ok;
const legit = issueCredential({ role: "user-tier", desk: "front-desk-17" });
const A = createVerifier("shop-aa").verifier; const chA = issueChallenge(A);
const pA = present(legit.credential, ["role"], chA.challenge, "shop-aa", now, chA.ticketPk);
const stale = cp(chA.head);
const first = acceptPresentation(chA.verifier, pA.presentation, now + 50, chA.head);
o.L_first_accept = first.ok;
o.L_updated_head_replay = acceptPresentation(chA.verifier, pA.presentation, now + 60, first.head).detail;
o.L_stale_head_replay = acceptPresentation(chA.verifier, pA.presentation, now + 70, stale).detail;
o.L_forged_head_replay = acceptPresentation(chA.verifier, pA.presentation, now + 80, { type: "qv-login-head@1", id: "shop-aa", seq: 9, issued: [pA.presentation.challenge], spent: [] }).detail;
createVerifier("shop-aa");
o.M5_recreate_verifier_replay = acceptPresentation({ ...chA.verifier }, pA.presentation, now + 90, stale).detail;
// unissued challenge with forged head, attacker controls ticket key: challenge not in ticket map
const fake = "deadbeef".repeat(4);
const p2 = present(legit.credential, ["role"], fake, "shop-aa", now, chA.ticketPk);
o.L_unissued_challenge_forged_head = acceptPresentation(chA.verifier, p2.presentation, now + 50, { type: "qv-login-head@1", id: "shop-aa", issued: [fake], spent: [] }).detail;
// capsule
const secret = crypto.getRandomValues(new Uint8Array(32));
const real = await dealCapsule(secret); const evil = await dealCapsule(new Uint8Array(32).fill(7));
o.F1_capsule_attacker_pack = (await openCapsule([evil.lines[0], evil.lines[1], evil.lines[3], evil.lines[4]], evil.pack)).ok;
const sw = await openCapsule([real.lines[0].replace(/^qvcap2 g1 m1/, "qvcap2 g2 m1"), real.lines[4], real.lines[6], real.lines[7]], real.pack);
o.H4_label_swap = { ok: sw.ok, secretCorrect: sw.ok ? eq(sw.secret, secret) : null };
console.log(JSON.stringify(o, null, 1));
