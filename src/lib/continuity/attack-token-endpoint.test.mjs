import test from "node:test";
import assert from "node:assert/strict";
import { createIdIssuer, createVerifier, issueAuthCode, pkcePair, redeemAuthCode, signIdToken, verifyIdToken } from "./identity.mjs";

// Item 7: the token endpoint had no client auth, no PKCE, and advertised ML-DSA-87 ID tokens it never issued.
test("token endpoint: a stolen code needs the PKCE verifier and the right client; ID tokens verify only under a pinned issuer", () => {
  const made = createVerifier("verifier-attack");
  const pkce = pkcePair();
  assert.equal(issueAuthCode(made.verifier, "c", { clientId: "app-1" }).detail, "S256 code challenge required");
  assert.equal(issueAuthCode(made.verifier, "c", { clientId: "app-1", codeChallenge: pkce.codeChallenge, method: "plain" }).detail, "S256 code challenge required");

  const stolen = issueAuthCode(made.verifier, "c", { clientId: "app-1", codeChallenge: pkce.codeChallenge });
  assert.equal(redeemAuthCode(stolen.code, made.verifier, { clientId: "app-1" }).detail, "PKCE check refused");
  assert.equal(redeemAuthCode(stolen.code, made.verifier, { clientId: "app-1", codeVerifier: pkce.codeVerifier }).detail, "code is not in this process", "burned on the first try");

  const other = issueAuthCode(made.verifier, "c", { clientId: "app-1", codeChallenge: pkce.codeChallenge });
  assert.equal(redeemAuthCode(other.code, made.verifier, { clientId: "attacker-app", codeVerifier: pkce.codeVerifier }).detail, "client refused");

  const good = issueAuthCode(made.verifier, "c", { clientId: "app-1", codeChallenge: pkce.codeChallenge });
  assert.equal(redeemAuthCode(good.code, made.verifier, { clientId: "app-1", codeVerifier: pkce.codeVerifier }).ok, true);

  const issuer = createIdIssuer();
  const attacker = createIdIssuer();
  const now = Date.now();
  const claims = { iss: "http://127.0.0.1", aud: "app-1", sub: "v", iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 300 };
  const expect = { iss: "http://127.0.0.1", aud: "app-1", now };
  assert.equal(verifyIdToken(signIdToken(issuer, claims), issuer.jwks, issuer.trust, expect).ok, true);
  assert.match(verifyIdToken(signIdToken(attacker, claims), attacker.jwks, issuer.trust, expect).detail, /not pinned/);
  assert.equal(verifyIdToken(signIdToken(issuer, { ...claims, aud: "app-2" }), issuer.jwks, issuer.trust, expect).ok, false);
  assert.equal(verifyIdToken(signIdToken(issuer, { ...claims, exp: claims.iat - 10 }), issuer.jwks, issuer.trust, expect).detail, "id token expired");
});
