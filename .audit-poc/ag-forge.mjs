import { seedDesk, dispatch, packageForAction, verifyPackage } from "../src/lib/actionguard/core.mjs";
import { dealQuorum, signQuorum } from "../src/lib/actionguard/frost.mjs";
import { dealPq, signPq } from "../src/lib/actionguard/pq.mjs";
const desk = seedDesk();
const ids = desk.actions.map(a => [a.id, a.state]);
console.log("seed actions:", JSON.stringify(ids));
// find any action and build its package
for (const a of desk.actions) {
  const pack = packageForAction(desk, a.id);
  if (!pack || !pack.patchDigest) continue;
  const before = verifyPackage(pack).checks;
  // attacker: own keys, no guardians involved
  const forged = { ...pack, frost: signQuorum(dealQuorum(), pack.patchDigest), pq: signPq(dealPq(), pack.patchDigest) };
  const after = verifyPackage(forged).checks;
  console.log(a.id, a.state, "before frost/pq:", before.frost_quorum, before.pq_dual, "| attacker-keyed after:", after.frost_quorum, after.pq_dual, "| integrity still:", after.package_integrity);
}
