/** Node client for /api/onboard: the same steps the /start wizard runs in a browser. */
import { createRequire } from "node:module";
import { createHash, createHmac } from "node:crypto";
import { keccakHex, onboardMessage, spendMessage } from "../../src/lib/qvitrn/onboard-core.mjs";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { ml_dsa65 } = require("@noble/post-quantum/ml-dsa.js");
const hex = (u) => Buffer.from(u).toString("hex");

/** Desk stress header: lifts the per-IP window only. Needs the operator key in env. */
export function deskHeader() {
  const raw = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
  if (!raw) return {};
  const key = raw.length > 64 ? raw.slice(-64) : raw;
  const derived = createHash("sha384").update("q-vitrn/desk-stress@1\n").update(key).digest();
  return { "x-qvitrn-desk": createHmac("sha256", derived).update(new Date().toISOString().slice(0, 10)).digest("hex") };
}

export function pqKeys(seed) {
  return ml_dsa65.keygen(seed ?? crypto.getRandomValues(new Uint8Array(32)));
}

async function j(res) {
  const text = await res.text();
  try { return { http: res.status, ...JSON.parse(text) }; } catch { return { http: res.status, ok: false, detail: text.slice(0, 200) }; }
}

export async function status(base, evm) {
  return j(await fetch(`${base}/api/onboard?evm=${evm}`, { signal: AbortSignal.timeout(30000) }));
}

export async function onboardWallet(base, wallet, keys, headers = {}, opts = {}) {
  const evm = wallet.address.toLowerCase();
  const st = opts.nonce ? { nonce: opts.nonce } : await status(base, evm);
  const nonce = st.nonce ?? "none";
  const pkKeccak = keccakHex(keys.publicKey);
  const message = onboardMessage({ evm, nonce, pkKeccak });
  const ecdsa = opts.badEcdsa ? "0x" + "11".repeat(65) : await wallet.signMessage(message);
  const sig = ml_dsa65.sign(new TextEncoder().encode(message), keys.secretKey);
  const res = await fetch(`${base}/api/onboard`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ evm, nonce, ecdsaSignature: ecdsa, publicKeyHex: hex(keys.publicKey), signatureHex: hex(sig) }),
    signal: AbortSignal.timeout(90000),
  });
  return j(res);
}

export async function spendOnce(base, wallet, keys, service, request, headers = {}, opts = {}) {
  const evm = wallet.address.toLowerCase();
  const st = await status(base, evm);
  const nonce = opts.nonce ?? (st.status?.gateNonce ?? 0) + 1;
  const requestHash = opts.requestHashOverride ?? createHash("sha384").update(JSON.stringify(request)).digest("hex");
  const amount = opts.amount ?? 1;
  const message = spendMessage({ evm, service, amount, nonce, request: requestHash });
  const sig = opts.badSig ? new Uint8Array(3309) : ml_dsa65.sign(new TextEncoder().encode(message), keys.secretKey);
  const res = await fetch(`${base}/api/onboard`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ op: "spend", evm, service, amount, nonce, request: requestHash, publicKeyHex: hex(keys.publicKey), signatureHex: hex(sig) }),
    signal: AbortSignal.timeout(90000),
  });
  return j(res);
}

/** Like the browser: sign with the mirror's nonce, re-sign with the server's expectedNonce on a 409. */
export async function spendLikeBrowser(base, wallet, keys, service, request, headers = {}, opts = {}) {
  let hint = 0;
  let last = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    last = await spendOnce(base, wallet, keys, service, request, headers, { ...opts, ...(hint ? { nonce: hint } : {}) });
    if (last.ok) return { ...last, attempts: attempt + 1 };
    if (typeof last.expectedNonce === "number") hint = last.expectedNonce;
    if (!["nonce", "busy", "net"].includes(last.step)) return { ...last, attempts: attempt + 1 };
    await new Promise((r) => setTimeout(r, last.step === "nonce" ? 200 + Math.floor(Math.random() * 400) : 2000));
  }
  return { ...last, attempts: 12 };
}

export async function refundSpend(base, wallet, authHash, reason = "test", headers = {}) {
  const res = await fetch(`${base}/api/onboard`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ op: "refund", evm: wallet.address.toLowerCase(), authHash, reason }),
    signal: AbortSignal.timeout(90000),
  });
  return j(res);
}
