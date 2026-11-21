import test from "node:test";
import assert from "node:assert/strict";
import { browserDeskId, deskIdFor, dismissNotice, noticeId, noticeKey, readNotices, rememberNotice } from "./notices.mjs";

function memory() {
  /** @type {Map<string, string>} */
  const m = new Map();
  return {
    getItem: (/** @type {string} */ key) => m.get(key) ?? null,
    setItem: (/** @type {string} */ key, /** @type {string} */ value) => void m.set(key, value),
    m,
  };
}

const held = {
  id: noticeId("synthetic", "demo/ledger", ".github/workflows/ci.yml", "sha384:abc"),
  at: "2026-11-15T00:00:00.000Z",
  decision: "HELD",
  path: ".github/workflows/ci.yml",
  repository: "demo/ledger",
  branch: "agent/ci-tweak",
  digest: "sha384:abc",
  where: "this desk",
  detail: "Needs your approval on this desk. It is not sent to anyone else.",
};

test("a held notice stays on one desk and is invisible on another", () => {
  const store = memory();
  const ada = deskIdFor("ada", store, "hedera");
  const mina = deskIdFor("mina", store, "hedera");
  assert.equal(ada, "hedera:github:ada");
  assert.notEqual(ada, mina);
  const first = rememberNotice(store, ada, held);
  assert.equal(first.length, 1);
  assert.equal(rememberNotice(store, ada, held).length, 1, "same notice is not duplicated");
  assert.equal(readNotices(store, mina).length, 0);
  assert.equal(readNotices(store, browserDeskId(store, "hedera")).length, 0);
  assert.equal(store.m.has(noticeKey(mina)), false);
});

test("dismissing one person's notice does not touch the other", () => {
  const store = memory();
  const ada = deskIdFor("Ada", store, "hedera");
  const browser = deskIdFor("", store, "hedera");
  rememberNotice(store, ada, held);
  rememberNotice(store, browser, { ...held, id: "browser-held" });
  assert.equal(dismissNotice(store, ada, held.id).length, 0);
  assert.equal(readNotices(store, browser).length, 1);
});

test("a bad login does not become a shared desk name", () => {
  const store = memory();
  assert.equal(deskIdFor("../shared", store, "hedera").startsWith("hedera:browser:"), true);
  assert.equal(deskIdFor("ok-user", store, "hedera"), "hedera:github:ok-user");
});
