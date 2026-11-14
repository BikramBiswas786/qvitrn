import * as c2 from "../node_modules/@noble/post-quantum/node_modules/@noble/curves/secp256k1.js";
const F = c2.secp256k1_FROST;
// Re-import local engine internals by evaluating module source with engine exported
import { readFileSync, writeFileSync } from "node:fs";
const src = readFileSync("../src/lib/actionguard/frost.mjs","utf8").replace('"../secp-compat.mjs"','"../src/lib/secp-compat.mjs"') + "\nexport { localFrost };\n";
writeFileSync("./_frost_local.mjs", src);
const { localFrost } = await import("./_frost_local.mjs");
const msg = new TextEncoder().encode("bind-check");
let ok = 0, n = 20;
for (let t = 0; t < n; t++) {
  const deal = F.trustedDealer({ min: 2, max: 3 });
  const ids = Object.keys(deal.secretShares).slice(t % 2, (t % 2) + 2);
  const cm = ids.map((id) => localFrost.commit(deal.secretShares[id]));
  const list = cm.map((x) => x.commitments);
  const shares = {}; ids.forEach((id, i) => (shares[id] = localFrost.signShare(deal.secretShares[id], deal.public, cm[i].nonces, list, msg)));
  try { F.aggregate(deal.public, list, msg, shares); ok++; } catch (e) { console.log("noble aggregate refused:", e.message); }
}
console.log(`local shares on noble deal, noble aggregate: ${ok}/${n}`);
