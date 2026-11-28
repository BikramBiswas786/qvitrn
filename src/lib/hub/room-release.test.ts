import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  approvalCopy,
  clearSessionKeys,
  DESK2_COPY,
  SAME_KEY_REFUSAL,
  createReleaserKey,
  distinctKeys,
  exportKeyFile,
  getSessionKey,
  keyFingerprint,
  parseKeyFile,
  setSessionKey,
  sealHubReceipt,
  shortFp,
  signWithKey,
  twoKeySuccess,
  verifyWithKey,
} from "./room-release.ts";
import { hubReceiptV2Canonical } from "./evidence.mjs";

const FORBIDDEN = /different releasers|different ML-DSA releasers|two[- ]person|dual[- ]control|2-person/i;
const desk2Files = ["src/lib/hub/write.ts", "src/routes/hub.room.tsx", "src/components/site/site-map.ts", "src/lib/hub/room-release.ts"];

test("no desk 2 source file can render 'different releasers' or two-person wording", () => {
  for (const file of desk2Files) {
    const text = readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8");
    const hit = text.match(FORBIDDEN);
    assert.equal(hit, null, `${file} still contains "${hit?.[0]}"`);
  }
});

test("the site map line for desk 2 is 'Two-key release record'", () => {
  const text = readFileSync(new URL("../../components/site/site-map.ts", import.meta.url), "utf8");
  const row = text.split("\n").find((line) => line.includes('to: "/hub/room"'));
  assert.ok(row);
  assert.match(row, /Two-key release record/);
});

test("success copy is exactly the approved sentence", () => {
  assert.equal(
    twoKeySuccess("ab12…cd34", "ef56…7890"),
    "Two distinct keys signed this release: ab12…cd34 and ef56…7890. This page can't confirm they belong to two different people.",
  );
});

test("approval copy is exactly the approved sentence and uses IST", () => {
  // 08:32 UTC is 14:02 IST.
  const text = approvalCopy({ index: 1, fileName: "Term-Sheet.pdf", fingerprint: "3f9a…c1d2", room: "Deal X", at: new Date("2026-11-28T08:32:00Z") });
  assert.equal(text, "Approval 1 of 2. You're signing: Term-Sheet.pdf, fingerprint 3f9a…c1d2, room 'Deal X', at 14:02 IST.");
  const late = approvalCopy({ index: 2, fileName: "a.pdf", fingerprint: "00…11", room: "R", at: new Date("2026-11-28T20:00:00Z") });
  assert.match(late, /^Approval 2 of 2\./);
  assert.match(late, /at 01:30 IST\.$/);
});

test("two signatures from the same key are one distinct key, not two", () => {
  const key = createReleaserKey("Alice");
  const message = new TextEncoder().encode("same hash");
  const a = { name: "Alice", publicKey: key.publicKey, signature: signWithKey(message, key) };
  const b = { name: "Bob", publicKey: key.publicKey, signature: signWithKey(message, key) };
  assert.equal(distinctKeys([a, b]).length, 1);
  const other = createReleaserKey("Bob");
  const c = { name: "Bob", publicKey: other.publicKey, signature: signWithKey(message, other) };
  assert.equal(distinctKeys([a, c]).length, 2);
  // Hex case must not make one key look like two.
  assert.equal(distinctKeys([a, { ...b, publicKey: key.publicKey.toUpperCase() }]).length, 1);
});

test("a key created for a releaser is kept for the session and not regenerated", () => {
  clearSessionKeys();
  assert.equal(getSessionKey("Alice"), undefined);
  const key = createReleaserKey("Alice");
  setSessionKey(key);
  assert.equal(getSessionKey("Alice")?.publicKey, key.publicKey);
  assert.equal(getSessionKey("Alice")?.publicKey, key.publicKey);
  clearSessionKeys();
  assert.equal(getSessionKey("Alice"), undefined);
});

test("a key file round-trips and signs; a tampered key file is refused", () => {
  const key = createReleaserKey("Alice");
  const file = exportKeyFile(key);
  assert.match(file, /"schema": "qv-hub-key@1"/);
  assert.match(file, /Keep this file private/);
  const back = parseKeyFile(file);
  assert.equal(back.ok, true);
  if (!back.ok) return;
  assert.equal(back.key.publicKey, key.publicKey);
  const message = new TextEncoder().encode("hello");
  assert.equal(verifyWithKey(signWithKey(message, back.key), message, back.key.publicKey), true);
  // A secret key that does not belong to the public key is refused.
  const other = createReleaserKey("Bob");
  const mismatched = JSON.stringify({ ...JSON.parse(file), secretKey: other.secretKey });
  assert.equal(parseKeyFile(mismatched).ok, false);
  assert.equal(parseKeyFile("not json").ok, false);
  assert.equal(parseKeyFile(JSON.stringify({ schema: "other" })).ok, false);
});

test("fingerprints are short, stable and differ between keys", () => {
  const a = createReleaserKey("A");
  const b = createReleaserKey("B");
  assert.equal(keyFingerprint(a.publicKey), keyFingerprint(a.publicKey));
  assert.notEqual(keyFingerprint(a.publicKey), keyFingerprint(b.publicKey));
  assert.match(shortFp(keyFingerprint(a.publicKey)), /^[0-9a-f]{4}…[0-9a-f]{4}$/);
});

test("the key-holder input has a real label and no placeholder-only name", () => {
  const page = readFileSync(new URL("../../routes/hub.room.tsx", import.meta.url), "utf8");
  assert.match(page, /<label htmlFor="room-key-holder"/);
  assert.match(page, /<input id="room-key-holder"/);
  assert.doesNotMatch(page, /placeholder=/);
  assert.equal(DESK2_COPY.nameLabel, "Key holder name");
});

test("desk 2 chrome matches the copy deck and notes are announced", () => {
  assert.equal(DESK2_COPY.title, "Two-key release");
  assert.equal(DESK2_COPY.kicker, "Two-key release record");
  assert.equal(DESK2_COPY.idle, "Add two key holders, then choose the file.");
  assert.equal(SAME_KEY_REFUSAL, "A second signature from the same key is refused. Use a different key.");
  assert.match(DESK2_COPY.lede, /can't confirm the keys belong to two different people/);
  assert.match(DESK2_COPY.keyDisclaimer, /does not prove who is at the keyboard/);
  const page = readFileSync(new URL("../../routes/hub.room.tsx", import.meta.url), "utf8");
  assert.match(page, /role="status" aria-live="polite"/);
  assert.match(page, /event\.key === "Escape"/);
});

test("the approval panel traps Tab and Shift+Tab, and returns focus on close", () => {
  const page = readFileSync(new URL("../../routes/hub.room.tsx", import.meta.url), "utf8");
  assert.match(page, /trapTabKey\(/);
  assert.match(page, /retainFocus\(/);
  assert.match(page, /event\.key === "Escape"/);
  assert.match(page, /panelRef\.current\?\.focus\(\)/);
  assert.match(page, /signButtons\.current\[who\]\?\.focus\(\)/);
});

test("the approval panel is a labelled dialog, and the file input has a visible label", () => {
  const page = readFileSync(new URL("../../routes/hub.room.tsx", import.meta.url), "utf8");
  assert.match(page, /role="dialog"/);
  assert.match(page, /aria-modal="true"/);
  assert.match(page, /aria-labelledby="room-approval-title"/);
  assert.match(page, /<h2 id="room-approval-title"/);
  assert.match(page, /<label htmlFor="room-file"/);
  assert.match(page, /<input id="room-file"/);
});

test("two session keys seal one v2 receipt, and a missing key is refused", () => {
  const ada = createReleaserKey("Ada");
  const ben = createReleaserKey("Ben");
  const hash = "ab".repeat(48);
  const signers = [ada, ben].map((key) => ({
    role: "releaser" as const,
    name: key.name,
    publicKey: key.publicKey,
    signature: signWithKey(new TextEncoder().encode("job"), key),
    job: {
      schema: "q-vitrn/job@1",
      tool: "room_release",
      payeeAccountId: "0.0.11396212",
      computeUnits: 0,
      rateMicroUsd: 0,
      purpose: "Two-key release",
      nonce: "abcdefgh",
      payloadSha384: hash,
    },
  }));
  const body = {
    desk: "room" as const,
    fileName: "note.txt",
    statement: "Series B",
    sha384: hash,
    signedAt: "2026-11-28T12:00:00.000Z",
    logs: [
      { network: "hedera-testnet" as const, topicId: "0.0.11345042", status: "anchored" as const, sequence: "1" },
      { network: "hedera-testnet" as const, topicId: "0.0.11345042", status: "anchored" as const, sequence: "2" },
    ],
  };
  const packed = sealHubReceipt(body, signers, [ada, ben]);
  assert.equal(packed.schema, "qv-hub-receipt@2");
  const canonical = new TextEncoder().encode(hubReceiptV2Canonical(packed));
  assert.equal(verifyWithKey(packed.signers[0].receiptSignature, canonical, ada.publicKey), true);
  assert.equal(verifyWithKey(packed.signers[1].receiptSignature, canonical, ben.publicKey), true);
  assert.throws(() => sealHubReceipt(body, signers, [ada]), /no longer in this tab/);
});
