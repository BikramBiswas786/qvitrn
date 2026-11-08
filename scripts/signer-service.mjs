#!/usr/bin/env node
/**
 * Desk-held external signer for Stage 1.
 * Holds HEDERA_OPERATOR_KEY in THIS process only. Main app talks over HTTP.
 * Never logs the key. Never writes the key to disk.
 *
 * Endpoints:
 *   GET  /health
 *   POST /submit-topic  { message: string } → { ok, sequence, tx, bytes }
 *   POST /sign-bytes    { bytesHex: string } → { ok, signatureHex, publicKey }
 *
 * Auth: Authorization: Bearer $SIGNER_TOKEN (required when SIGNER_TOKEN is set).
 */
import http from "node:http";
import {
  AccountId,
  Client,
  Hbar,
  PrivateKey,
  TopicId,
  TopicMessageSubmitTransaction,
} from "@hiero-ledger/sdk";

const PORT = Number(process.env.SIGNER_PORT || 8787);
const OPERATOR = process.env.HEDERA_OPERATOR_ID || "0.0.10015230";
const TOPIC = process.env.HEDERA_TOPIC_ID || "0.0.11345042";
const TOKEN = process.env.SIGNER_TOKEN || "";

const hex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
  console.error("signer: missing HEDERA_OPERATOR_KEY");
  process.exit(1);
}
const key = PrivateKey.fromStringECDSA(hex);
const pub = key.publicKey.toStringRaw();

function auth(req) {
  if (!TOKEN) return true;
  const h = req.headers.authorization || "";
  return h === `Bearer ${TOKEN}`;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function submitTopic(message) {
  if (typeof message !== "string" || message.length === 0) {
    return { ok: false, detail: "message required" };
  }
  const bytes = Buffer.byteLength(message);
  if (bytes > 1024) return { ok: false, detail: `message too long: ${bytes}` };
  const client = Client.forTestnet();
  client.setOperator(AccountId.fromString(OPERATOR), key);
  client.setMaxTransactionFee(new Hbar(2));
  try {
    const tx = await new TopicMessageSubmitTransaction()
      .setTopicId(TopicId.fromString(TOPIC))
      .setMessage(message)
      .execute(client);
    const receipt = await tx.getReceipt(client);
    return {
      ok: receipt.status.toString() === "SUCCESS",
      status: receipt.status.toString(),
      sequence: receipt.topicSequenceNumber?.toString() ?? null,
      tx: tx.transactionId.toString(),
      bytes,
      operatorId: OPERATOR,
      signer: "desk-held-external-signer",
      publicKey: pub,
    };
  } finally {
    client.close();
  }
}

function signBytes(bytesHex) {
  const clean = String(bytesHex || "").replace(/^0x/, "").trim();
  if (!/^[0-9a-fA-F]+$/.test(clean) || clean.length % 2 !== 0) {
    return { ok: false, detail: "bytesHex must be even hex" };
  }
  const bytes = Buffer.from(clean, "hex");
  const sig = key.sign(bytes);
  return {
    ok: true,
    signatureHex: Buffer.from(sig).toString("hex"),
    publicKey: pub,
    operatorId: OPERATOR,
    note: "secp256k1 signature over raw bytes (Hedera body bytes), not AWS ECDSA_SHA_256",
  };
}

const server = http.createServer(async (req, res) => {
  res.setHeader("content-type", "application/json");
  try {
    if (req.method === "GET" && req.url === "/health") {
      res.end(JSON.stringify({ ok: true, operatorId: OPERATOR, publicKey: pub, hasToken: Boolean(TOKEN) }));
      return;
    }
    if (!auth(req)) {
      res.statusCode = 401;
      res.end(JSON.stringify({ ok: false, detail: "unauthorized" }));
      return;
    }
    const raw = await readBody(req);
    let body = {};
    if (raw.length) {
      try {
        body = JSON.parse(raw.toString("utf8"));
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, detail: "invalid json" }));
        return;
      }
    }
    if (req.method === "POST" && req.url === "/submit-topic") {
      const out = await submitTopic(body.message);
      res.statusCode = out.ok ? 200 : 400;
      res.end(JSON.stringify(out));
      return;
    }
    if (req.method === "POST" && req.url === "/sign-bytes") {
      const out = signBytes(body.bytesHex);
      res.statusCode = out.ok ? 200 : 400;
      res.end(JSON.stringify(out));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ ok: false, detail: "not found" }));
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 200) : "error";
    res.statusCode = 500;
    res.end(JSON.stringify({ ok: false, detail: msg }));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(JSON.stringify({ listening: `http://127.0.0.1:${PORT}`, operatorId: OPERATOR, publicKey: pub }));
});
