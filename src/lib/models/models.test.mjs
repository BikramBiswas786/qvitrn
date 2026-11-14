import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MODEL, MODEL_KEY, MODELS, classicRef, createCat5Signer, makeCat5, makeHybrid, modelStatusCopy, readModel, verifyByModel, verifyCat5, verifyHybrid, writeModel } from "./models.mjs";

const ROOT = "ab".repeat(48);
const OTHER = "cd".repeat(48);
const ref = classicRef({ sequence: 1156, root: ROOT, keyId: "k" });
// Stand-in for the mirror: the ledger has ROOT at #1156 and nothing else.
const ledger = async (/** @type {any} */ r) => (r.ledger.sequence === "1156" ? { ok: true, root: ROOT } : { ok: false, detail: "NO_MESSAGE" });
const ledgerDown = async () => ({ ok: false, detail: "mirror unreachable" });

function memory() {
  /** @type {Map<string, string>} */
  const m = new Map();
  return { getItem: (/** @type {string} */ k) => m.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => void m.set(k, v), m };
}

test("model preference: classic by default, only a model name is stored", () => {
  const store = memory();
  assert.equal(DEFAULT_MODEL, "classic");
  assert.equal(readModel(store), "classic");
  for (const name of MODELS) {
    assert.equal(writeModel(store, name).ok, true);
    assert.equal(readModel(store), name);
  }
  assert.equal(writeModel(store, "secretKey=abc").ok, false);
  assert.equal(store.m.get(MODEL_KEY), "hybrid", "a refused value does not overwrite");
  assert.deepEqual([...store.m.keys()], [MODEL_KEY]);
  store.setItem(MODEL_KEY, "garbage");
  assert.equal(readModel(store), "classic");
  assert.equal(readModel(null), "classic");
  const copy = modelStatusCopy("hybrid");
  assert.match(copy.defaultLine, /Fresh-install default: Classic/);
  assert.equal(copy.activeLine, "Active selection: hybrid.");
  assert.match(modelStatusCopy("nope").activeLine, /classic/);
});

test("classic mode: passes on the ledger seal alone, fails on a wrong root or a missing message", async () => {
  assert.equal((await verifyByModel("classic", { classic: ref, checkClassic: ledger })).ok, true);
  assert.equal((await verifyByModel("classic", { classic: classicRef({ sequence: 1156, root: OTHER }), checkClassic: ledger })).ok, false);
  assert.equal((await verifyByModel("classic", { classic: classicRef({ sequence: 9, root: ROOT }), checkClassic: ledger })).ok, false);
  assert.equal((await verifyByModel("classic", { classic: ref })).ok, false, "no checker, no pass");
});

test("new mode: category-5 pair, pinned or labelled self-consistent; foreign keys and edits refused", async () => {
  const signer = createCat5Signer();
  const subject = { digest: "ef".repeat(48) };
  const pair = makeCat5(signer, subject);
  const pinned = await verifyByModel("new", { cat5: pair, trust: signer.trust, subject });
  assert.equal(pinned.ok, true);
  assert.equal(pinned.cat5?.assurance, "pinned");
  assert.equal(verifyCat5(pair).assurance, "self-consistent only");
  const stranger = createCat5Signer();
  assert.match(verifyCat5(makeCat5(stranger, subject), signer.trust).detail, /not pinned/);
  assert.equal(verifyCat5({ ...pair, subject: { digest: "00".repeat(48) } }, signer.trust).ok, false, "edited subject");
  assert.equal(verifyCat5(pair, signer.trust, { digest: "00".repeat(48) }).ok, false, "pair for another digest");
  const swapped = { ...pair, slhDsa: makeCat5(stranger, subject).slhDsa };
  assert.equal(verifyCat5(swapped, signer.trust).ok, false, "one half from another signer");
});

test("both mode: two unbound artifacts, each judged; fails if either fails", async () => {
  const signer = createCat5Signer();
  const subject = { digest: ROOT };
  const cat5 = makeCat5(signer, subject);
  const good = await verifyByModel("both", { classic: ref, cat5, trust: signer.trust, subject, checkClassic: ledger });
  assert.equal(good.ok, true);
  assert.equal(good.classic?.ok, true);
  assert.equal(good.cat5?.ok, true);
  const badClassic = await verifyByModel("both", { classic: ref, cat5, trust: signer.trust, subject, checkClassic: ledgerDown });
  assert.equal(badClassic.ok, false);
  assert.equal(badClassic.cat5?.ok, true, "the other verdict still shows");
  const badCat5 = await verifyByModel("both", { classic: ref, cat5, trust: createCat5Signer().trust, subject, checkClassic: ledger });
  assert.equal(badCat5.ok, false);
  assert.equal(badCat5.classic?.ok, true);
});

test("hybrid mode: one bound receipt; passes only if the ledger seal AND the pair pass", async () => {
  const made = makeHybrid(ref);
  assert.equal(made.ok, true);
  const receipt = /** @type {any} */ (made.receipt);
  const good = await verifyHybrid(receipt, { trust: made.trust, checkClassic: ledger });
  assert.equal(good.ok, true, good.detail);
  assert.equal(good.assurance, "pinned");

  // Classic half fails: mirror down, ledger has another root, or the receipt points at another sequence.
  assert.equal((await verifyHybrid(receipt, { trust: made.trust, checkClassic: ledgerDown })).ok, false);
  const otherRoot = async () => ({ ok: true, root: OTHER });
  const r1 = await verifyHybrid(receipt, { trust: made.trust, checkClassic: otherRoot });
  assert.equal(r1.ok, false);
  assert.equal(r1.cat5.ok, true);
  assert.match(r1.detail, /classic half/);

  // Category-5 half fails: unpinned signer, edited signature, or classic ref swapped after signing.
  const r2 = await verifyHybrid(receipt, { trust: makeHybrid(ref).trust, checkClassic: ledger });
  assert.equal(r2.ok, false);
  assert.equal(r2.classic.ok, true);
  assert.match(r2.detail, /category-5 half/);
  const flipped = structuredClone(receipt);
  flipped.cat5.mlDsa87.value = flipped.cat5.mlDsa87.value.replace(/^./, (/** @type {string} */ c) => (c === "A" ? "B" : "A"));
  assert.equal((await verifyHybrid(flipped, { trust: made.trust, checkClassic: ledger })).ok, false);
  const moved = structuredClone(receipt);
  moved.classic = classicRef({ sequence: 1157, root: ROOT });
  const movedLedger = async () => ({ ok: true, root: ROOT });
  const r3 = await verifyHybrid(moved, { trust: made.trust, checkClassic: movedLedger });
  assert.equal(r3.ok, false, "the pair is bound to the original ledger reference");
  assert.equal(r3.classic.ok, true);

  // Both fail.
  assert.equal((await verifyHybrid(flipped, { trust: made.trust, checkClassic: ledgerDown })).ok, false);
  // No ledger seal, no hybrid.
  assert.equal(makeHybrid({ type: "qv-classic-ref@1", algorithm: "ML-DSA-65", ledger: {}, root: ROOT }).ok, false);
  assert.equal((await verifyByModel("hybrid", { receipt, trust: made.trust, checkClassic: ledger })).ok, true);
});

test("stress: 25 hybrid receipts and 25 one-bit edits", async () => {
  const signer = createCat5Signer();
  let passed = 0;
  let refused = 0;
  for (let i = 0; i < 25; i += 1) {
    const root = i.toString(16).padStart(2, "0").repeat(48);
    const r = classicRef({ sequence: 2000 + i, root });
    const check = async (/** @type {any} */ x) => ({ ok: x.ledger.sequence === String(2000 + i), root });
    const made = /** @type {any} */ (makeHybrid(r, signer));
    if ((await verifyHybrid(made.receipt, { trust: signer.trust, checkClassic: check })).ok) passed += 1;
    const bad = structuredClone(made.receipt);
    bad.classic.root = (i + 1).toString(16).padStart(2, "0").repeat(48);
    if (!(await verifyHybrid(bad, { trust: signer.trust, checkClassic: async () => ({ ok: true, root: bad.classic.root }) })).ok) refused += 1;
  }
  assert.equal(passed, 25);
  assert.equal(refused, 25);
});
