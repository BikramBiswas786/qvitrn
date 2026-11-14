import assert from "node:assert/strict";
import dgram from "node:dgram";
import test from "node:test";
import { createVerifier, issueAuthCode, pkcePair, verifyIdToken } from "./identity.mjs";
import { dnsLabelOf, dnsQuery, listenLocal, smtpExchange } from "./localnet.mjs";
import { createAlias, hostDirectory, publishAlias } from "./post.mjs";

/** @param {any} [port] @param {any} [name] */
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
  const bo = publishAlias(createAlias("bo-desk").alias).card;
  const ada = publishAlias(createAlias("ada-desk").alias).card;
  const hosted = hostDirectory([bo, ada]);
  assert.equal((await listenLocal({ type: "qv-alias-directory@1", cards: [bo, ada] }, hosted.trust)).ok, false, "an unsigned directory is refused");
  const bound = await listenLocal(hosted.directory, hosted.trust);
  assert.equal(bound.ok, true, bound.detail);
  try {
    const known = await smtpExchange(bound.smtpPort, [
      "EHLO qvitrn.local",
      `MAIL FROM:<${ada.id}@qvitrn.local>`,
      `RCPT TO:<${bo.id}@qvitrn.local>`,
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
      `MAIL FROM:<${ada.id}@qvitrn.local>`,
      "RCPT TO:<nobody@qvitrn.local>",
      "DATA",
      "sealed",
      ".",
      "QUIT",
    ]);
    assert.match(missing.replies, /550 unknown/);
    assert.doesNotMatch(missing.replies, /354|250 queued/, "after a 550 the session ends; DATA is never read");
    const stranger = await smtpExchange(bound.smtpPort, ["EHLO qvitrn.local", "MAIL FROM:<ceo@bank.example>", `RCPT TO:<${bo.id}@qvitrn.local>`, "DATA", "x", ".", "QUIT"]);
    assert.match(stranger.replies, /550 sender not listed/);
    assert.doesNotMatch(stranger.replies, /354|250 queued/);
    const mx = await ask(bound.dnsPort, `${dnsLabelOf(bo.id)}.qvitrn.local`);
    assert.equal(mx.readUInt16BE(2) & 0x000f, 0);
    assert.equal(mx.readUInt16BE(6), 1);
    const nx = await ask(bound.dnsPort, "nobody.qvitrn.local");
    assert.equal(nx.readUInt16BE(2) & 0x000f, 3);
    const discovery = await fetch(`http://127.0.0.1:${bound.httpPort}/.well-known/openid-configuration`);
    const doc = await discovery.json();
    assert.equal(doc.issuer, `http://127.0.0.1:${bound.httpPort}`);
    assert.deepEqual(doc.id_token_signing_alg_values_supported, ["ML-DSA-87"]);
    assert.deepEqual(doc.code_challenge_methods_supported, ["S256"]);
    assert.deepEqual(doc.token_endpoint_auth_methods_supported, ["client_secret_basic"]);
    const base = `http://127.0.0.1:${bound.httpPort}`;
    const [clientId, secret] = Object.entries(bound.clients)[0];
    const basic = /** @param {any} [id] @param {any} [pass] */ (id, pass) => `Basic ${Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(pass)}`).toString("base64")}`;
    const post = /** @param {any} [auth] @param {any} [fields] */ (auth, fields) => fetch(`${base}/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...(auth ? { authorization: auth } : {}) }, body: new URLSearchParams(fields) });
    const verifier = createVerifier("verifier-local");
    const pkce = pkcePair();
    const coded = issueAuthCode(verifier.verifier, "challenge-local", { clientId, codeChallenge: pkce.codeChallenge });
    const fields = { grant_type: "authorization_code", code: coded.code, verifier: verifier.verifier.id, code_verifier: pkce.codeVerifier };
    assert.equal((await post(null, fields)).status, 401, "no client auth");
    assert.equal((await post(basic(clientId, "wrong-secret"), fields)).status, 401, "wrong client secret");
    const first = await post(basic(clientId, secret), fields);
    assert.equal(first.status, 200);
    const tokens = await first.json();
    const jwks = await (await fetch(`${base}/jwks`)).json();
    const checked = verifyIdToken(tokens.id_token, jwks, bound.issuerTrust, { iss: base, aud: clientId });
    assert.equal(checked.ok, true, checked.detail);
    const parts = tokens.id_token.split(".");
    const tampered = `${parts[0]}.${Buffer.from(JSON.stringify({ ...checked.claims, sub: "admin" })).toString("base64url")}.${parts[2]}`;
    assert.equal(verifyIdToken(tampered, jwks, bound.issuerTrust, { iss: base, aud: clientId }).ok, false);
    const again = await post(basic(clientId, secret), fields);
    assert.equal(again.status, 400);
    const pkce2 = pkcePair();
    const coded2 = issueAuthCode(verifier.verifier, "challenge-local-2", { clientId, codeChallenge: pkce2.codeChallenge });
    const wrongPkce = await post(basic(clientId, secret), { ...fields, code: coded2.code, code_verifier: pkcePair().codeVerifier });
    assert.equal(wrongPkce.status, 400);
    assert.equal((await wrongPkce.json()).error_description, "PKCE check refused");
    assert.match(bound.detail, /Not the public internet/);
  } finally {
    bound.close();
  }
});
