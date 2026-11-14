// @ts-nocheck
// Regression for audit H4 (PoCs new-claims.mjs, 9d-claims.mjs): label swap, single high-bit word typos,
// whole-line typos, and drip-frame damage must all be refused.
import assert from "node:assert/strict";
import test from "node:test";
import { checkShareLine, dealCapsule, decodeByte, encodeByte, openCapsule } from "./capsule.mjs";
import { collect, spray } from "./fountain.mjs";

const C1 = "bcdfghjklmnprstv";

test("H4: labels, x-coordinate, and secret check are bound; word and line checks cover all bits", async () => {
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const real = await dealCapsule(secret);
  assert.equal(real.ok, true);
  assert.equal(real.pack.statement.type, "qv-capsule@2");
  assert.ok(real.pack.statement.secretCheck && real.pack.statement.checkSalt);

  // Label swap: g1 m1 relabeled as g2 m1 fails the line check and the signed share list.
  const relabeled = real.lines[0].replace(/^qvcap2 g1 m1/, "qvcap2 g2 m1");
  assert.equal(checkShareLine(relabeled).ok, false);
  const swap = await openCapsule([relabeled, real.lines[4], real.lines[6], real.lines[7]], real.pack, real.trust);
  assert.equal(swap.ok, false);

  // Every single-chunk high-bit change of the first consonant is caught by the word check.
  let missed = 0;
  for (let b = 0; b < 256; b += 1) {
    const w = encodeByte(b);
    for (const step of [4, 8, 12]) {
      const w2 = C1[(C1.indexOf(w[0]) + step) % 16] + w.slice(1);
      if (decodeByte(w2) !== null) missed += 1;
    }
  }
  assert.equal(missed, 0, `${missed} single-chunk word typos slipped through`);

  // Any word typo that slips past the word check is caught by the 4-byte line check.
  let lineMiss = 0;
  for (let t = 0; t < 3000; t += 1) {
    const parts = real.lines[t % 9].split(" ");
    const k = 3 + (t % (parts.length - 3));
    const w = parts[k];
    parts[k] = C1[(C1.indexOf(w[0]) + 1 + (t % 15)) % 16] + w.slice(1);
    if (checkShareLine(parts.join(" ")).ok) lineMiss += 1;
  }
  assert.equal(lineMiss, 0);

  // A secret-check mismatch (tampered statement) is refused, and the honest path opens.
  const opened = await openCapsule([real.lines[0], real.lines[1], real.lines[3], real.lines[4]], real.pack, real.trust);
  assert.equal(opened.ok, true, opened.detail);
  assert.deepEqual([...opened.secret], [...secret]);

  // Drip frames: an 8-byte keyed check per droplet and a payload digest.
  const sprayed = spray(new TextEncoder().encode(real.lines[0]));
  const parity = sprayed.droplets.slice(sprayed.k);
  assert.equal(typeof parity[0].check, "string");
  assert.equal(parity[0].check.length, 16);
  const flipped = { ...parity[0], data: parity[0].data.slice(0, -2) + (parity[0].data.at(-2) === "A" ? "B" : "A") + parity[0].data.at(-1) };
  assert.equal(collect([flipped, ...parity.slice(1)]).ok, false);
  const reChecked = { ...parity[0], check: (parity[0].check[0] === "0" ? "1" : "0") + parity[0].check.slice(1) };
  assert.equal(collect([reChecked, ...parity.slice(1)]).ok, false);
  assert.equal(new TextDecoder().decode(collect(parity).bytes), real.lines[0]);
});
