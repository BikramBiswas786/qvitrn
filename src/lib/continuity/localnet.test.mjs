import assert from "node:assert/strict";
import dgram from "node:dgram";
import test from "node:test";
import { createVerifier, issueAuthCode } from "./identity.mjs";
import { dnsQuery, listenLocal, smtpExchange } from "./localnet.mjs";

function ask(port, name) {
  return new Promise((resolve) => {
    const socket = dgram.createSocket("udp4");
    socket.on("message", (message) => {
      socket.close();
      resolve(message);
    });
    socket.send(dnsQuery(name), port, "127.0.0.1");
  });
}

test("localhost SMTP, DNS, and the token endpoint answer only this directory", async () => {
  const directory = {
    type: "qv-alias-directory@1",
    cards: [{ type: "qv-alias-card@1", id: "bo-desk", state: "active" }],
  };
  const bound = await listenLocal(directory);
  assert.equal(bound.ok, true, bound.detail);
  try {
    const known = await smtpExchange(bound.smtpPort, [
      "EHLO qvitrn.local",
      "MAIL FROM:<ada-desk@qvitrn.local>",
      "RCPT TO:<bo-desk@qvitrn.local>",
      "DATA",
      "sealed",
      ".",
      "QUIT",
    ]);
    assert.equal(known.ok, true);
    assert.match(known.replies, /250 ok/);
    assert.match(known.replies, /250 queued/);
    const missing = await smtpExchange(bound.smtpPort, [
      "EHLO qvitrn.local",
      "MAIL FROM:<ada-desk@qvitrn.local>",
      "RCPT TO:<nobody@qvitrn.local>",
      "QUIT",
    ]);
    assert.match(missing.replies, /550 unknown/);
    const mx = await ask(bound.dnsPort, "bo-desk.qvitrn.local");
    assert.equal(mx.readUInt16BE(2) & 0x000f, 0);
    assert.equal(mx.readUInt16BE(6), 1);
    const nx = await ask(bound.dnsPort, "nobody.qvitrn.local");
    assert.equal(nx.readUInt16BE(2) & 0x000f, 3);
    const discovery = await fetch(`http://127.0.0.1:${bound.httpPort}/.well-known/openid-configuration`);
    const doc = await discovery.json();
    assert.equal(doc.issuer, `http://127.0.0.1:${bound.httpPort}`);
    assert.deepEqual(doc.id_token_signing_alg_values_supported, ["ML-DSA-87"]);
    const verifier = createVerifier("verifier-local");
    const coded = issueAuthCode(verifier.verifier, "challenge-local");
    const first = await fetch(`http://127.0.0.1:${bound.httpPort}/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code: coded.code, verifier: verifier.verifier.id }),
    });
    assert.equal(first.status, 200);
    const again = await fetch(`http://127.0.0.1:${bound.httpPort}/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code: coded.code, verifier: verifier.verifier.id }),
    });
    assert.equal(again.status, 400);
    assert.match(bound.detail, /Not the public internet/);
  } finally {
    bound.close();
  }
});
