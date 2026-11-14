import { createAlias, publishAlias, sendMail } from "../src/lib/continuity/post.mjs";
import { hybridKeygen, hybridDecapsulate } from "../src/lib/continuity/hybrid3.mjs";
import { gcm } from "@noble/ciphers/aes.js";
const b64 = (u) => btoa(String.fromCharCode(...u)); const unb64 = (v) => Uint8Array.from(atob(v), (c) => c.charCodeAt(0));
const ada = createAlias("ada-desk"), bo = createAlias("bo-desk");
const boCard = publishAlias(bo.alias).card;
const k = [hybridKeygen(), hybridKeygen(), hybridKeygen()];
const forged = { ...boCard, boxPk: b64(k[0].publicKey), inboxPk: b64(k[1].publicKey), devicePk: b64(k[2].publicKey) }; // same id + label as bo
const s = sendMail(ada.alias, forged, "for-bo-only", "wire the funds to acct 77");
const L = s.letter;
const parts = [hybridDecapsulate(unb64(L.kem), k[0].secretKey), hybridDecapsulate(unb64(L.inboxKem), k[1].secretKey), hybridDecapsulate(unb64(L.deviceKem), k[2].secretKey)];
const key = parts[0].map((_, i) => parts[0][i] ^ parts[1][i] ^ parts[2][i]);
const aad = new TextEncoder().encode(`qv-post@1|${L.id}|${L.from}|${L.to}|${L.subjectHash}`);
const pt = gcm(key, unb64(L.nonce), aad).decrypt(unb64(L.cipher));
const n = (pt[510] << 8) | pt[511];
console.log(JSON.stringify({ sendAcceptedForgedCard: s.ok, letterToField: L.to === boCard.id, attackerRead: new TextDecoder().decode(pt.subarray(0, n)) }));
