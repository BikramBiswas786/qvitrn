import assert from "node:assert/strict";
import test from "node:test";

const FILE = "0.0.11396236";

test("public mirror file route is 404 and the app names FileContentsQuery", async () => {
  const mirror = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/files/${FILE}`);
  assert.equal(mirror.status, 404);
  const app = await fetch(`https://qvitrn.vercel.app/api/vault?file=${FILE}`);
  const body = await app.json();
  assert.equal(app.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.retrieval, "FileContentsQuery");
  assert.equal(body.mirrorFileRoute, 404);
  assert.equal(body.mirrorRest, false);
  assert.equal(typeof body.packSha384, "string");
  assert.equal(body.packSha384.length, 96);
});
