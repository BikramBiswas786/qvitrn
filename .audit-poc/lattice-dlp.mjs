// PoC: qv-vault@4 public pack publishes G*root; root alone (+ public pack) opens the file.
// A Shor-capable attacker gets root from G*root. Here we stand in for Shor by reading root from two member shares.
import { sealNote, openOwnShare } from "../src/lib/continuity/lattice.mjs";
import { Fn, Point } from "../src/lib/secp-compat.mjs";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha384 } from "@noble/hashes/sha2.js";
import { aeskw, gcm } from "@noble/ciphers/aes.js";
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const s = sealNote("TOP SECRET lattice note 42");
const env = s.vault.pack.envelope;
const pub = JSON.parse(JSON.stringify(s.vault)); // what is published
// "oracle": derive root (stand-in for Shor on env.feldman.group[0])
const lag = (pts) => pts.reduce((acc, [x, y], i) => { let l = Fn.ONE; pts.forEach(([xj], j) => { if (i !== j) l = Fn.mul(l, Fn.div(Fn.neg(Fn.create(BigInt(xj))), Fn.sub(Fn.create(BigInt(x)), Fn.create(BigInt(xj))))); }); return Fn.add(acc, Fn.mul(y, l)); }, Fn.ZERO);
const m = (g, i) => s.members.find((x) => x.groupId === g && x.memberIndex === i);
const g1 = openOwnShare(m("devices", 1), s.vault.pack).share.value;      // group 1 secret (memberThreshold 1)
const g3 = openOwnShare(m("offline", 1), s.vault.pack).share.value;      // group 3 secret
const root = lag([[1, g1], [3, g3]]);
console.log("G*root equals PUBLIC feldman.group[0]:", Point.BASE.multiply(root).toBytes(true).toString() === unb64(pub.pack.envelope.feldman.group[0]).toString());
console.log("G*groupSecret(devices) equals PUBLIC feldman.members.devices[0]:", Point.BASE.multiply(g1).toBytes(true).toString() === unb64(pub.pack.envelope.feldman.members.devices[0]).toString());
// open using ONLY public pack + root scalar
const e = pub.pack.envelope;
const kek = hkdf(sha384, Fn.toBytes(root), unb64(e.recoveryWrap.salt), new TextEncoder().encode(["qv-lattice@2", e.vaultId, String(e.epoch), e.packageDigest, "recovery-root"].join("|")), 32);
const dek = aeskw(kek).decrypt(unb64(e.recoveryWrap.wrappedDek));
console.log("Opened from public pack + discrete log of a public point:", new TextDecoder().decode(gcm(dek, unb64(e.nonce)).decrypt(unb64(e.ciphertext))));
// single offline/devices member secret is a full group; its scalar is also DL of a public point.
