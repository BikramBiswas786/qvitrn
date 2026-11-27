import assert from "node:assert/strict";
import test from "node:test";
import { apiMajor, classifyWallets, connectionDecision, within } from "./connector.mjs";

test("api major accepts the connector version string", () => {
  assert.equal(apiMajor("4.0.1"), 4);
  assert.equal(apiMajor("3.2.0"), 3);
  assert.equal(apiMajor(4), 4);
  assert.equal(apiMajor(""), null);
  assert.equal(apiMajor(undefined), null);
});

test("wallets are discovered by value, not by a fixed injection key", () => {
  const bag = {
    notTheLaceKey: { rdns: "io.lace.wallet", name: "Lace", apiVersion: "4.0.0", connect() {} },
    oneAm: { rdns: "com.midnight.1am", name: "1AM", apiVersion: "4.2.0", connect() {} },
    old: { rdns: "io.lace.wallet", name: "Old Lace", apiVersion: "3.0.0", connect() {} },
    inert: { rdns: "example.wallet", apiVersion: "4.0.0" },
  };
  const { compatible, rejected } = classifyWallets(bag);
  assert.deepEqual(compatible.map((wallet) => wallet.name), ["Lace", "1AM"]);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].apiVersion, "3.0.0");
  assert.deepEqual(classifyWallets(undefined), { compatible: [], rejected: [] });
});

test("a Preview address still signs in when the wallet cannot confirm the indexer", () => {
  const loose = connectionDecision({ status: "disconnected" }, "mn_addr_preview1abc");
  assert.equal(loose.ok, true);
  assert.match(loose.reason, /indexer/);
  assert.equal(connectionDecision(undefined, "mn_addr_preview1abc").ok, true);
  assert.equal(connectionDecision({ status: "connected", networkId: "preprod" }, "mn_addr_preview1abc").ok, false);
});

test("a hung wallet call is rejected instead of leaving the button busy", async () => {
  await assert.rejects(within(new Promise(() => {}), 30, "wallet silent"), /wallet silent/);
  assert.equal(await within(Promise.resolve("mn_addr_preview"), 50, "late"), "mn_addr_preview");
});

test("a session is kept only when status is connected on Preview", () => {
  assert.equal(connectionDecision(undefined).ok, false);
  assert.equal(connectionDecision({ status: "connecting", networkId: "preview" }).ok, false);
  assert.equal(connectionDecision({ status: "connected", networkId: "preprod" }).ok, false);
  assert.match(connectionDecision({ status: "connected" }).reason, /Preview/);
  assert.equal(connectionDecision({ status: "connected", networkId: "preview" }).ok, true);
});
