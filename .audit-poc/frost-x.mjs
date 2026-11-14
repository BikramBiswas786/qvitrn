import * as c2 from "../node_modules/@noble/post-quantum/node_modules/@noble/curves/secp256k1.js";
import { dealQuorum, signQuorum } from "../src/lib/actionguard/frost.mjs";
console.log("noble 2.x exports:", Object.keys(c2).filter(k=>/frost/i.test(k)));
const F = c2.secp256k1_FROST;
if (F) {
  const d = dealQuorum(); const msg = "sha384:abc";
  const p = signQuorum(d, msg);
  const sig = Uint8Array.from(atob(p.signature), c=>c.charCodeAt(0)); const pk = Uint8Array.from(atob(p.groupPublicKey), c=>c.charCodeAt(0));
  console.log("noble 2.x FROST.verify accepts local-engine sig:", F.verify(sig, new TextEncoder().encode(msg), pk));
  // reverse: noble signs, local verify
  const deal = F.trustedDealer({min:2,max:3}); const ids = Object.keys(deal.secretShares).slice(0,2);
  const cm = ids.map(id=>F.commit(deal.secretShares[id])); const list = cm.map(x=>x.commitments);
  const shares = {}; ids.forEach((id,i)=>shares[id]=F.signShare(deal.secretShares[id], deal.public, cm[i].nonces, list, new TextEncoder().encode(msg)));
  const s2 = F.aggregate(deal.public, list, new TextEncoder().encode(msg), shares);
  const { verifyQuorum } = await import("../src/lib/actionguard/frost.mjs");
  const b64 = (u)=>btoa(String.fromCharCode(...u));
  console.log("local verifyQuorum accepts noble 2.x sig:", verifyQuorum({ deal:"TRUSTED_DEALER_NOT_DKG", algorithm:"FROST-secp256k1-SHA256-v1", postQuantum:false, message:msg, signature:b64(s2), groupPublicKey:b64(deal.public.commitments[0]) }, msg));
}
