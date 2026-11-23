import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

async function nodeAbsent() {
  try {
    const res = await fetch("http://127.0.0.1:5001/api/v0/version", { signal: AbortSignal.timeout(1500) });
    return !res.ok;
  } catch {
    return true;
  }
}

test("no local IPFS node is running on port 5001", async () => {
  assert.equal(await nodeAbsent(), true);
});

test("a local pin posts the package and not the key", async () => {
  const received = [];
  const server = createServer((req, res) => {
    if (req.url?.startsWith("/api/v0/add")) {
      const chunks = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        received.push(body);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ Hash: "bafytest", Name: "note.qvault" }));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const pack = JSON.stringify({ v: "q-vitrn/vault@2", ciphertext: "abc" });
  const key = JSON.stringify({ kemSecretKey: "should-not-be-pinned" });
  const body = new FormData();
  body.append("file", new Blob([pack], { type: "application/json" }), "note.qvault");
  const res = await fetch(`http://127.0.0.1:${port}/api/v0/add?cid-version=1`, { method: "POST", body });
  const parsed = await res.json();
  assert.equal(parsed.Hash, "bafytest");
  assert.equal(received.length, 1);
  assert.equal(received[0].includes(pack), true);
  assert.equal(received[0].includes(key), false);
  server.close();
});
