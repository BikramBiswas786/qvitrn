import assert from "node:assert/strict";
import test from "node:test";
import { classifyInventory, existedCanonical, inventoryCanonical, releaseCanonical } from "./desk.mjs";

test("a bank inventory marks RSA and ECDH for replacement and leaves ML-KEM", () => {
  const rows = classifyInventory("TLS ECDHE-RSA on the VPN\nML-KEM-768 on the new gateway\nAES-256-GCM disk");
  assert.equal(rows[0].kind, "replace");
  assert.match(rows[0].note, /2035/);
  assert.equal(rows[1].kind, "keep");
  assert.equal(rows[2].kind, "keep");
  assert.match(inventoryCanonical(rows), /^qv-pki-inventory@1\n/);
});

test("the existence line names the file and not its bytes", () => {
  const line = existedCanonical({ fileName: "lab-note.pdf", sha384: "ab", claim: "filed before the grant", at: "2026-11-28T06:30:00.000Z" });
  assert.match(line, /^qv-existed@1\n/);
  assert.equal(line.includes("lab-note.pdf"), true);
  assert.equal(line.includes("filed before the grant"), true);
});

test("a data-room release binds the room, the hash and the condition", () => {
  const line = releaseCanonical({ room: "Series B", sha384: "cd", condition: "both counsel sign" });
  assert.match(line, /room: Series B/);
  assert.match(line, /condition: both counsel sign/);
});
