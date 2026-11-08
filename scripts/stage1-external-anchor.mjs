#!/usr/bin/env node
/**
 * Land a Stage 1 topic note through the external signer (not via main-app env).
 * Usage: SIGNER_URL=http://127.0.0.1:8787 SIGNER_TOKEN=... node scripts/stage1-external-anchor.mjs
 */
import { createHash } from "node:crypto";

if (process.env.STAGE1_SIGNER_ANCHOR !== "1") {
  console.error("refusing");
  process.exit(1);
}

const url = (process.env.SIGNER_URL || "http://127.0.0.1:8787").replace(/\/$/, "");
const token = process.env.SIGNER_TOKEN || "";

const noteObj = {
  v: "q-vitrn/stage@2",
  stage: 1,
  path: "external-signer",
  kms: false,
  signer: "desk-held-external-signer",
  note: "Topic message submitted by a process that holds the operator key; main app sent the body over HTTP.",
  digestAlg: "SHA-384 commitment on topic; Hedera body signed secp256k1 (not AWS ECDSA_SHA_256)",
};
const message = JSON.stringify(noteObj);
const sha384 = createHash("sha384").update(message).digest("hex");
if (Buffer.byteLength(message) > 1024) {
  console.error("too long", Buffer.byteLength(message));
  process.exit(1);
}

const headers = { "content-type": "application/json" };
if (token) headers.authorization = `Bearer ${token}`;

const res = await fetch(`${url}/submit-topic`, {
  method: "POST",
  headers,
  body: JSON.stringify({ message }),
});
const body = await res.json();
console.log(JSON.stringify({ ...body, messageSha384: sha384, note: noteObj }, null, 0));
if (!body.ok) process.exit(1);
