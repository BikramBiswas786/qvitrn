// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";
import { asChain, asSeatId, seatMatchesChain, CHAIN_BY_SEAT } from "./ids.mjs";
import { cookieKeyMissingInProduction, isLiveRequested, rejectMismatchedSeat } from "./guard.mjs";
import { tokenCookieName, appCookieName, handshakeDeskCookie, railSessionCookie, legacyTokenCookieName } from "./cookies.mjs";
import { sealKey, pendingKey, openKey, dustKey, LEGACY_SEAL_PREFIX, clearAllOpenDesks } from "./storage.mjs";
import { createDesk, unlockDesk } from "../gate.mjs";
import { deskIdFor, noticeKey, rememberNotice, readNotices } from "../notices.mjs";
import { deskIdForArchive } from "../archive.mjs";
import { handleActionGuard } from "../http.mjs";

function memory() {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
    keys: () => [...map.keys()],
  };
}

test("seat ids map only to their own chain", () => {
  assert.equal(asChain("1"), "midnight");
  assert.equal(asChain("2"), "starknet");
  assert.equal(asChain("3"), "hedera");
  assert.equal(asSeatId("midnight"), "1");
  assert.equal(seatMatchesChain("1", "midnight"), true);
  assert.equal(seatMatchesChain("1", "hedera"), false);
  assert.equal(seatMatchesChain("2", "midnight"), false);
  assert.equal(CHAIN_BY_SEAT["3"], "hedera");
});

test("storage keys and cookies include the chain and do not collide across seats", () => {
  assert.equal(sealKey("midnight", "ada/ledger"), "qv-desk-seal@2:midnight:ada~ledger");
  assert.equal(sealKey("hedera", "ada/ledger"), "qv-desk-seal@2:hedera:ada~ledger");
  assert.notEqual(sealKey("midnight", "ada/ledger"), sealKey("hedera", "ada/ledger"));
  assert.notEqual(pendingKey("midnight"), pendingKey("starknet"));
  assert.notEqual(openKey("midnight"), openKey("hedera"));
  assert.equal(dustKey("midnight"), "qvitrn-midnight-dust@2:midnight");
  assert.equal(tokenCookieName("midnight", "ada/ledger"), "ag_gh_midnight_ada_ledger");
  assert.equal(tokenCookieName("hedera", "ada/ledger"), "ag_gh_hedera_ada_ledger");
  assert.notEqual(tokenCookieName("1", "ada/ledger"), tokenCookieName("3", "ada/ledger"));
  assert.equal(appCookieName("starknet"), "ag_app_starknet");
  assert.equal(handshakeDeskCookie("hedera"), "ag_desk_hedera");
  assert.equal(railSessionCookie("midnight"), "ag_rail_midnight");
  assert.equal(legacyTokenCookieName("ada/ledger"), "ag_gh_ada_ledger");
  assert.equal(LEGACY_SEAL_PREFIX, "qv-desk-seal@1:");
  assert.equal(deskIdForArchive("ada", "ada", "ledger", "midnight"), "midnight:github:ada");
  assert.notEqual(deskIdForArchive("ada", "ada", "ledger", "midnight"), deskIdForArchive("ada", "ada", "ledger", "hedera"));
});

test("a desk sealed on Person 1 does not unlock on Person 3", async () => {
  const storage = memory();
  const created = await createDesk(storage, "Ada/Ledger", "correct horse battery", "midnight");
  assert.equal(created.ok, true);
  assert.equal(storage.keys().some((key) => key.includes("qv-desk-seal@2:midnight:ada~ledger")), true);
  const other = await unlockDesk(storage, "ada/ledger", "correct horse battery", "hedera");
  assert.equal(other.ok, false);
  assert.equal(other.missing, true);
  const same = await unlockDesk(storage, "ada/ledger", "correct horse battery", "midnight");
  assert.equal(same.ok, true);
});

test("notices on Person 1 are invisible on Person 3", () => {
  const store = memory();
  const p1 = deskIdFor("ada", store, "midnight");
  const p3 = deskIdFor("ada", store, "hedera");
  assert.equal(p1, "midnight:github:ada");
  assert.equal(p3, "hedera:github:ada");
  assert.notEqual(noticeKey(p1), noticeKey(p3));
  rememberNotice(store, p1, {
    id: "n1",
    at: "2026-11-21T00:00:00.000Z",
    decision: "HELD",
    path: "x",
    repository: "ada/ledger",
    branch: "main",
    digest: "sha384:aa",
    where: "this desk",
    detail: "held",
  });
  assert.equal(readNotices(store, p1).length, 1);
  assert.equal(readNotices(store, p3).length, 0);
});

test("switching seats clears every open desk record", () => {
  const storage = memory();
  storage.setItem(openKey("midnight"), "ada/ledger");
  storage.setItem(openKey("starknet"), "ada/other");
  storage.setItem(openKey("hedera"), "ada/third");
  clearAllOpenDesks(storage);
  assert.equal(storage.getItem(openKey("midnight")), null);
  assert.equal(storage.getItem(openKey("starknet")), null);
  assert.equal(storage.getItem(openKey("hedera")), null);
});

test("approve-report refuses a non-Hedera seat and does not write a topic", async () => {
  const request = new Request("https://qvitrn.vercel.app/api/action-guard", {
    method: "POST",
    headers: { origin: "https://qvitrn.vercel.app", "content-type": "application/json" },
    body: JSON.stringify({
      op: "approve-report",
      seat: "1",
      chain: "midnight",
      model: "classic",
      evidence: { owner: "ada", repository: "ledger", decision: "ALLOWED" },
    }),
  });
  const response = await handleActionGuard(request);
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.match(String(body.detail || ""), /Hedera|this desk|Person 3|does not write/i);
});

test("dry-run is the default unless confirm is testnet-move", () => {
  assert.equal(isLiveRequested({}), false);
  assert.equal(isLiveRequested({ dryRun: true, confirm: "testnet-move" }), false);
  assert.equal(isLiveRequested({ confirm: "testnet-move" }), true);
  assert.equal(isLiveRequested({ confirm: "yes" }), false);
});

test("production refuses plaintext Action Guard cookies when the cookie key is missing", () => {
  const previousVercel = process.env.VERCEL_ENV;
  const previousKey = process.env.ACTION_GUARD_COOKIE_KEY;
  process.env.VERCEL_ENV = "production";
  delete process.env.ACTION_GUARD_COOKIE_KEY;
  try {
    assert.equal(cookieKeyMissingInProduction(), true);
  } finally {
    if (previousVercel === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previousVercel;
    if (previousKey === undefined) delete process.env.ACTION_GUARD_COOKIE_KEY;
    else process.env.ACTION_GUARD_COOKIE_KEY = previousKey;
  }
});

test("per-chain rail endpoints reject a seat or chain mismatch", () => {
  const midnight = rejectMismatchedSeat("midnight", { action: "anchor", chain: "hedera", seat: "3", dryRun: true });
  assert.equal(midnight?.status, 403);
  assert.match(midnight.detail, /does not write hedera/i);
  const starknet = rejectMismatchedSeat("starknet", { chain: "midnight", seat: "1", dryRun: true });
  assert.equal(starknet?.status, 403);
  const hedera = rejectMismatchedSeat("hedera", { chain: "hedera", seat: "1", confirm: "testnet-move" });
  assert.equal(hedera?.status, 403);
  assert.match(hedera.detail, /Seat 1 does not match the hedera desk/);
  assert.equal(rejectMismatchedSeat("hedera", { chain: "hedera", seat: "3", dryRun: true }), null);
});
