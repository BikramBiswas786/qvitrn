import { test } from "node:test";
import assert from "node:assert/strict";
import { singleFlight, makeSerial, makeUnseen } from "../src/lib/qvitrn/read-flight.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("singleFlight: 12 parallel callers for one key start one read", async () => {
  const map = new Map();
  let started = 0;
  const read = async () => { started += 1; await sleep(30); return "pkg"; };
  const out = await Promise.all(Array.from({ length: 12 }, () => singleFlight(map, "0.0.1", read)));
  assert.equal(started, 1);
  assert.deepEqual(new Set(out), new Set(["pkg"]));
  assert.equal(map.size, 0);
});

test("singleFlight: a failed read is not cached and the next caller retries", async () => {
  const map = new Map();
  let n = 0;
  await assert.rejects(singleFlight(map, "k", async () => { n += 1; throw new Error("x"); }));
  assert.equal(await singleFlight(map, "k", async () => { n += 1; return 2; }), 2);
  assert.equal(n, 2);
});

test("makeSerial + makeUnseen: a burst over distinct ids stops at the cap even if the mirror shows none", async () => {
  const serial = makeSerial();
  const unseen = makeUnseen(90_000);
  const CAP = 6;
  const mirrorCount = 0; // the mirror has not caught up
  let paid = 0;
  const attempt = () => serial(async () => {
    if (mirrorCount + unseen.count() >= CAP) return 429;
    unseen.add();
    await sleep(5);
    paid += 1;
    return 200;
  });
  const res = await Promise.all(Array.from({ length: 20 }, attempt));
  assert.equal(paid, CAP);
  assert.equal(res.filter((s) => s === 429).length, 20 - CAP);
});

test("makeSerial keeps going after a task throws", async () => {
  const serial = makeSerial();
  await assert.rejects(serial(async () => { throw new Error("boom"); }));
  assert.equal(await serial(async () => 7), 7);
});

test("makeUnseen forgets reads older than the window", () => {
  const u = makeUnseen(1000);
  u.add(0); u.add(500);
  assert.equal(u.count(900), 2);
  assert.equal(u.count(1200), 1);
  assert.equal(u.count(2000), 0);
});
