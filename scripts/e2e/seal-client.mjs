/** Node client for /api/seal that runs the same steps as src/lib/qvitrn/seal-browser.ts (pay and seal in one request). */
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import * as S from "../seal/seal-core.mjs";
import { keccakHex, spendMessage } from "../../src/lib/qvitrn/onboard-core.mjs";
import { status } from "./onboard-client.mjs";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { ml_dsa65 } = require("@noble/post-quantum/ml-dsa.js");
const hex = (u) => Buffer.from(u).toString("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sealRequest = (i) => ({ v: "q-vitrn/seal-request@1", payer: i.payer, alg: "ML-DSA-65", n: i.n, bytes: i.bytes, root: i.root, key: i.key });
export const sealRequestHash = (r) => createHash("sha384").update(JSON.stringify(r)).digest("hex");

export async function postSeal(base, body, headers = {}) {
  const t = Date.now();
  try {
    const r = await fetch(`${base}/api/seal`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(150_000) });
    const text = await r.text();
    try {
      return { http: r.status, ms: Date.now() - t, ...JSON.parse(text) };
    } catch {
      return { http: r.status, ms: Date.now() - t, ok: false, step: "net", detail: text.slice(0, 200) };
    }
  } catch (e) {
    return { http: 0, ms: Date.now() - t, ok: false, step: "net", detail: String(e?.message ?? e) };
  }
}

/** items: [{ length, leaf(Uint8Array) }]. Returns { result, calls, ms, authHash, spendBody, body }. */
export async function sealLikeBrowser(base, wallet, keys, payer, items, headers = {}) {
  const t0 = Date.now();
  const evm = wallet.address.toLowerCase();
  const entries = items.map((x) => S.entry(x.length, x.leaf));
  const n = entries.length;
  const bytes = items.reduce((t, x) => t + x.length, 0);
  const root = S.toHex(S.merkleRoot(entries));
  const signature = ml_dsa65.sign(S.signedMessage({ root, n, bytes }), keys.secretKey);
  const key = S.keyId(keys.publicKey);
  const body = { op: "seal", payer, leaves: items.map((x) => ({ length: x.length, leaf: S.toHex(x.leaf) })), root, publicKeyHex: hex(keys.publicKey), signatureHex: hex(signature) };
  const requestHash = sealRequestHash(sealRequest({ payer, n, bytes, root, key }));
  const calls = [];
  let nonce = 0;
  let authHash = "";
  let spendBody = null;
  let r = { ok: false };
  for (let attempt = 0; attempt < 12; attempt++) {
    if (!nonce) nonce = ((await status(base, evm)).status?.gateNonce ?? 0) + 1;
    const sig = ml_dsa65.sign(new TextEncoder().encode(spendMessage({ evm, service: "seal", amount: 1, nonce, request: requestHash })), keys.secretKey);
    authHash = keccakHex(sig).replace(/^0x/, "");
    spendBody = { evm, nonce, request: requestHash, publicKeyHex: hex(keys.publicKey), signatureHex: hex(sig) };
    r = await postSeal(base, { ...body, spend: spendBody }, headers);
    calls.push({ kind: "pay+seal", http: r.http, ms: r.ms, step: r.step, detail: r.ok ? undefined : r.detail });
    if (r.ok || r.charged !== false) break;
    if (r.step === "nonce" || r.step === "busy") {
      nonce = typeof r.expectedNonce === "number" ? r.expectedNonce : 0;
      await sleep(r.step === "nonce" ? 200 + Math.floor(Math.random() * 400) : 2000);
      continue;
    }
    if (r.step === "net") break;
    return { ok: false, notCharged: true, result: r, calls, ms: Date.now() - t0, authHash: "", body, spendBody };
  }
  if (r.authHash) authHash = r.authHash;
  for (let i = 0; !r.ok && i < 300 && ["continue", "busy", "net"].includes(r.step); i++) {
    if (r.step !== "continue") await sleep(3000);
    r = await postSeal(base, { ...body, payment: { authHash } }, headers);
    calls.push({ kind: "continue", http: r.http, ms: r.ms, step: r.step, written: r.written, total: r.total, detail: r.ok ? undefined : r.detail });
  }
  return { ok: Boolean(r.ok), result: r, calls, ms: Date.now() - t0, authHash, body, spendBody, entries };
}
