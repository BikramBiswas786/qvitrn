/**
 * qv-localnet@1
 * SMTP, DNS, and an OIDC token endpoint bound to 127.0.0.1.
 * The token endpoint needs client_secret_basic and an S256 PKCE verifier, and returns an ML-DSA-87 ID token
 * whose key is published at /jwks and pinned in the issuer's trust root.
 * Not a public MX. Not public DNS. Not a public issuer.
 */
import dgram from "node:dgram";
import http from "node:http";
import net from "node:net";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createIdIssuer, redeemAuthCode, signIdToken } from "./identity.mjs";
import { verifyCard } from "./aliascard.mjs";
import { verifyDirectory } from "./smtp.mjs";

/** @param {any} [name] */
function encodeName(name) {
  const parts = [];
  for (const label of name.split(".").filter(/** @param {any} [item] */ (item) => item.length > 0)) {
    parts.push(Buffer.from([label.length]), Buffer.from(label));
  }
  parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}

/** @param {any} [packet] @param {any} [offset] */
function readName(packet, offset) {
  const labels = [];
  let cursor = offset;
  while (cursor < packet.length && packet[cursor] !== 0) {
    const size = packet[cursor];
    if (size > 63) return null;
    cursor += 1;
    labels.push(packet.subarray(cursor, cursor + size).toString("utf8"));
    cursor += size;
  }
  return { name: labels.join("."), next: cursor + 1 };
}

/** Alias ids are longer than a DNS label; the label is the first 60 hex digits of the id, after "q". * @param {any} [id]
 */
export function dnsLabelOf(id) {
  return `q${String(id).replace(/^sha512:/, "").slice(0, 60)}`;
}

/** @param {any} [query] @param {any} [directory] */
function mxAnswer(query, directory) {
  const parsed = readName(query, 12);
  if (!parsed) return null;
  const label = parsed.name.split(".")[0];
  const known = directory.cards.some(/** @param {any} [card] */ (card) => typeof card?.id === "string" && dnsLabelOf(card.id) === label && card.state !== "retired");
  const header = Buffer.alloc(12);
  query.copy(header, 0, 0, 2);
  header.writeUInt16BE(known ? 0x8180 : 0x8183, 2);
  header.writeUInt16BE(1, 4);
  header.writeUInt16BE(known ? 1 : 0, 6);
  const question = query.subarray(12, parsed.next + 4);
  if (!known) return Buffer.concat([header, question]);
  const exchange = encodeName("127.0.0.1.mx.qvitrn.local");
  const answer = Buffer.alloc(12 + exchange.length);
  answer.writeUInt16BE(0xc00c, 0);
  answer.writeUInt16BE(15, 2);
  answer.writeUInt16BE(1, 4);
  answer.writeUInt32BE(30, 6);
  answer.writeUInt16BE(2 + exchange.length, 10);
  answer.writeUInt16BE(10, 12);
  exchange.copy(answer, 14);
  return Buffer.concat([header, question, answer]);
}

/** @param {any} [directory] @param {any} [path] */
function listed(directory, path) {
  const inner = path.trim().replace(/^</, "").replace(/>$/, "");
  const id = inner.lastIndexOf("@") > 0 ? inner.slice(0, inner.lastIndexOf("@")) : "";
  const card = directory.cards.find(/** @param {any} [item] */ (item) => item?.id === id);
  return card && card.state !== "retired" && verifyCard(card).ok ? card : null;
}

/** A 550 ends the session: the server says goodbye and closes, so DATA after it is never read. * @param {any} [socket]
 * @param {any} [directory]
 */
function smtpSession(socket, directory) {
  let state = "ehlo";
  let pending = "";
  socket.write("220 qvitrn.local ESMTP\r\n");
  socket.on("data", /** @param {any} [chunk] */ (chunk) => {
    if (state === "closed") return;
    pending += chunk.toString("utf8");
    let cut;
    while ((cut = pending.indexOf("\r\n")) >= 0) {
      const line = pending.slice(0, cut);
      pending = pending.slice(cut + 2);
      const upper = line.toUpperCase();
      if (state === "body") {
        if (line === ".") {
          socket.write("250 queued\r\n");
          state = "quit";
        }
        continue;
      }
      if (state === "ehlo" && upper.startsWith("EHLO ")) {
        state = "mail";
        socket.write("250 qvitrn.local\r\n");
      } else if (state === "mail" && upper.startsWith("MAIL FROM:")) {
        if (!listed(directory, line.slice(10))) {
          socket.write("550 sender not listed\r\n221 bye\r\n");
          state = "closed";
          socket.end();
          return;
        }
        state = "rcpt";
        socket.write("250 ok\r\n");
      } else if (state === "rcpt" && upper.startsWith("RCPT TO:")) {
        if (!listed(directory, line.slice(8))) {
          socket.write("550 unknown\r\n221 bye\r\n");
          state = "closed";
          socket.end();
          return;
        }
        state = "data";
        socket.write("250 ok\r\n");
      } else if (state === "data" && upper === "DATA") {
        state = "body";
        socket.write("354 end with .\r\n");
      } else if (upper === "QUIT") {
        socket.write("221 bye\r\n");
        socket.end();
      } else {
        socket.write("500 no\r\n");
      }
    }
  });
}

/** @param {any} [request] */
function readBody(request) {
  return new Promise((resolve) => {
    /** @type {any} */
    const chunks = [];
    request.on("data", /** @param {any} [chunk] */ (chunk) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

/** @param {any} [directory] @param {any} [trust] */ /**
 * @param {any} directory
 * @param {any} trust
 * @param {{ issuer?: any, clients?: Record<string, string> }} [options]
 */
export function listenLocal(directory, trust, options = {}) {
  if (directory?.type !== "qv-alias-directory@1" || !Array.isArray(directory.cards)) {
    return Promise.resolve({ ok: false, detail: "directory file required" });
  }
  const signed = verifyDirectory(directory, trust);
  if (!signed.ok) return Promise.resolve(signed);
  const issuerKeys = options.issuer ?? createIdIssuer();
  const clients = options.clients ?? { "qv-local-client": randomBytes(24).toString("base64url") };
  const digest = /** @param {any} [text] */ (text) => createHash("sha256").update(String(text)).digest();
  const clientOk = /** @param {any} [header] */ (header) => {
    if (typeof header !== "string" || !header.startsWith("Basic ")) return null;
    const raw = Buffer.from(header.slice(6), "base64").toString("utf8");
    const cut = raw.indexOf(":");
    if (cut < 1) return null;
    const id = decodeURIComponent(raw.slice(0, cut));
    const secret = decodeURIComponent(raw.slice(cut + 1));
    const known = Object.prototype.hasOwnProperty.call(clients, id) ? clients[id] : null;
    const same = timingSafeEqual(digest(secret), digest(known ?? randomBytes(24).toString("hex")));
    return known && same ? id : null;
  };
  const smtp = net.createServer((socket) => smtpSession(socket, directory));
  const dns = dgram.createSocket("udp4");
  dns.on("message", (query, remote) => {
    const answer = mxAnswer(query, directory);
    if (answer) dns.send(answer, remote.port, remote.address);
  });
  const web = http.createServer(async (request, response) => {
    const host = request.headers.host || "127.0.0.1";
    if (request.method === "GET" && request.url === "/.well-known/openid-configuration") {
      const issuer = `http://${host}`;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({
        issuer,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code"],
        token_endpoint_auth_methods_supported: ["client_secret_basic"],
        code_challenge_methods_supported: ["S256"],
        id_token_signing_alg_values_supported: ["ML-DSA-87"],
        subject_types_supported: ["public"],
      }));
      return;
    }
    if (request.method === "GET" && request.url === "/jwks") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(issuerKeys.jwks));
      return;
    }
    if (request.method === "POST" && request.url === "/token") {
      const raw = await readBody(request);
      const clientId = clientOk(request.headers.authorization);
      if (!clientId) {
        response.writeHead(401, { "content-type": "application/json", "www-authenticate": 'Basic realm="qvitrn.local"' });
        response.end(JSON.stringify({ error: "invalid_client" }));
        return;
      }
      const params = new URLSearchParams(raw);
      if (params.get("grant_type") !== "authorization_code") {
        response.writeHead(400, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: "unsupported_grant_type" }));
        return;
      }
      const redeemed = redeemAuthCode(params.get("code") || "", { type: "qv-verifier@1", id: params.get("verifier") || "" }, { clientId, codeVerifier: params.get("code_verifier") || "" });
      if (!redeemed.ok) {
        response.writeHead(400, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: "invalid_grant", error_description: redeemed.detail }));
        return;
      }
      const iat = Math.floor(Date.now() / 1000);
      const idToken = signIdToken(issuerKeys, { iss: `http://${host}`, aud: clientId, sub: redeemed.verifierId, iat, exp: iat + 300 });
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify({ access_token: redeemed.challenge, token_type: "Bearer", expires_in: 300, id_token: idToken }));
      return;
    }
    response.writeHead(404);
    response.end();
  });
  return new Promise((resolve) => {
    smtp.listen(0, "127.0.0.1", () => {
      dns.bind(0, "127.0.0.1", () => {
        web.listen(0, "127.0.0.1", () => {
          const smtpPort = /** @type {import('node:net').AddressInfo} */ (smtp.address()).port;
          const dnsPort = dns.address().port;
          const httpPort = /** @type {import('node:net').AddressInfo} */ (web.address()).port;
          resolve({
            ok: true,
            smtpPort,
            dnsPort,
            httpPort,
            issuerTrust: issuerKeys.trust,
            clients,
            detail: "Mail, name lookup, and sign-in endpoints are on 127.0.0.1. Not the public internet.",
            close() {
              smtp.close();
              dns.close();
              web.close();
            },
          });
        });
      });
    });
  });
}

/** @param {any} [name] */
export function dnsQuery(name) {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(0x1234, 0);
  header.writeUInt16BE(0x0100, 2);
  header.writeUInt16BE(1, 4);
  return Buffer.concat([header, encodeName(name), Buffer.from([0x00, 0x0f, 0x00, 0x01])]);
}

/** @param {any} [port] @param {any} [lines] */
export function smtpExchange(port, lines) {
  return new Promise((resolve) => {
    const socket = net.connect(port, "127.0.0.1");
    let replies = "";
    let sent = false;
    socket.on("data", (chunk) => {
      replies += chunk.toString("utf8");
      if (!sent && replies.includes("220 ")) {
        sent = true;
        socket.write(`${lines.join("\r\n")}\r\n`);
      }
      if (replies.includes("221 bye")) {
        socket.end();
        resolve({ ok: true, replies });
      }
    });
    socket.on("error", () => resolve({ ok: false, replies }));
  });
}
