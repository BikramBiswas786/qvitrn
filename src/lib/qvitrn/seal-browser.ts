/** Browser side of /seal: leaves, signing, precheck, pay once, seal, refund once if refused. */
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import * as S from "./seal-batch.mjs";
import { toHex } from "./bytes";
import { gateStatus, pqKeysFor, refundCredit } from "./onboard-browser";
import { keccakHex, spendMessage } from "./onboard-core.mjs";
import { utf8 } from "./bytes";
import { SEAL_PRICE_QVUSD, SEAL_SERVICE, sealRequest, sealRequestHash } from "./seal-request";

export type LeafFile = { name: string; size: number; leaf: string };

/** SHA-384("q-vitrn/seal@1" || u64be(size) || every byte), read in 4 MB slices. */
export async function leafOfFile(file: File, onProgress?: (done: number) => void): Promise<LeafFile> {
  if (file.size === 0) throw new Error(`${file.name} is empty. A seal must cover at least one byte.`);
  const h = S.leafHasher(file.size);
  const step = 4 * 1024 * 1024;
  for (let o = 0; o < file.size; o += step) {
    h.update(new Uint8Array(await file.slice(o, Math.min(file.size, o + step)).arrayBuffer()));
    onProgress?.(Math.min(file.size, o + step));
  }
  return { name: file.name, size: file.size, leaf: toHex(h.digest()) };
}

const annSlot = (id: string) => `qvitrn.sealkey.${id}`;
function readAnnouncement(id: string): { kfirst: number; klast: number } | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(annSlot(id)) ?? "null") as { kfirst: number; klast: number } | null;
    return v && Number.isInteger(v.kfirst) && Number.isInteger(v.klast) ? v : undefined;
  } catch {
    return undefined;
  }
}

export type SealResult = {
  timing?: { thisRequestMs: number; sinceStartMs: number };
  restarts?: number;
  ok: true;
  sequence: string;
  topic: string;
  transactionId: string;
  root: string;
  n: number;
  bytes: number;
  alg: string;
  keyId: string;
  announcement: { kfirst: number; klast: number; announcedNow: boolean };
  material: { topic: string; first: number; last: number };
  commitment: string;
  proofs: S.SealProof[];
  messages: number;
  payment: { sequence: string; spendTx: string; authHash: string };
  detail: string;
};

type Reply = { ok: boolean; detail?: string; step?: string; status?: number; charged?: boolean; authHash?: string; expectedNonce?: number; written?: number; total?: number };

async function post<T>(body: unknown): Promise<T & Reply> {
  const res = await fetch("/api/seal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) }).catch(() => null);
  if (!res) return { ok: false, step: "net", detail: "The network timed out." } as T & Reply;
  return (await res.json().catch(() => ({ ok: false, step: "net", detail: `HTTP ${res.status}` }))) as T & Reply;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Seal a batch: sign the root, then one request pays (lattice-signed, checked before any charge)
 * and writes the seal. A big batch continues over more requests with the same payment. If the desk
 * still refuses after the payment, the credit is refunded once.
 */
export async function sealFiles(input: { evm: string; payer: string; files: LeafFile[]; onStep: (s: string) => void }): Promise<{ ok: true; result: SealResult } | { ok: false; error: string; refund?: { ok: boolean; detail: string; refundSequence?: string; refundCreditTx?: string } }> {
  const { payer, files, onStep } = input;
  const evm = input.evm.toLowerCase();
  const keys = pqKeysFor(evm); // the wallet's gate-bound ML-DSA-65 key, kept in this browser
  const entries = files.map((f) => S.entry(f.size, S.fromHex(f.leaf)));
  const n = entries.length;
  const bytes = files.reduce((t, f) => t + f.size, 0);
  const root = S.toHex(S.merkleRoot(entries));
  onStep(`Signing the batch root with ${S.ALG} in this browser`);
  const signature = ml_dsa65.sign(S.signedMessage({ root, n, bytes }), keys.secretKey);
  const id = S.keyId(keys.publicKey);
  const body = { payer, leaves: files.map((f) => ({ length: f.size, leaf: f.leaf })), root, publicKeyHex: toHex(keys.publicKey), signatureHex: toHex(signature), announcement: readAnnouncement(id) };
  const request = sealRequest({ payer, n, bytes, root, key: id });
  const requestHash = sealRequestHash(request);

  // 1. Pay and seal in one request. The desk checks the batch and the limits before it charges.
  let nonce = 0;
  let authHash = "";
  let r: SealResult & Reply = { ok: false } as SealResult & Reply;
  for (let attempt = 0; attempt < 10; attempt++) {
    if (!nonce) nonce = ((await gateStatus(evm).catch(() => null))?.status?.gateNonce ?? 0) + 1;
    const message = spendMessage({ evm, service: SEAL_SERVICE, amount: SEAL_PRICE_QVUSD, nonce, request: requestHash });
    const spendSig = ml_dsa65.sign(utf8(message), keys.secretKey);
    authHash = keccakHex(spendSig).replace(/^0x/, "");
    onStep(`Paying ${SEAL_PRICE_QVUSD} QVUSD credit for the whole batch (lattice-signed) and writing the seal`);
    r = await post<SealResult>({ op: "seal", ...body, spend: { evm, nonce, request: requestHash, publicKeyHex: toHex(keys.publicKey), signatureHex: toHex(spendSig) } });
    if (r.ok || r.charged !== false) break;
    if (r.step === "nonce" || r.step === "busy") {
      nonce = typeof r.expectedNonce === "number" ? r.expectedNonce : 0;
      await sleep(r.step === "nonce" ? 200 + Math.floor(Math.random() * 400) : 2000);
      continue;
    }
    if (r.step === "net") break; // unknown: the payment may have gone through; ask by authHash below
    return { ok: false, error: `Not charged: ${r.detail}` };
  }
  if (r.authHash) authHash = r.authHash;
  // 2. Continue a big batch, or recover from a timeout, with the same payment.
  for (let i = 0; !r.ok && i < 200 && (r.step === "continue" || r.step === "busy" || r.step === "net"); i++) {
    if (r.step === "continue") onStep(`Writing the witness: ${r.written} of ${r.total} messages`);
    if (r.step !== "continue") await sleep(3000);
    const before = r;
    r = await post<SealResult>({ op: "seal", ...body, payment: { authHash } });
    // No record of this payment: the first request never charged (it timed out before paying).
    if (!r.ok && before.step === "net" && r.charged === undefined && r.status === 402) return { ok: false, error: `Not charged: ${before.detail}` };
  }
  if (r.ok) {
    const result = r as SealResult;
    if (!result.proofs?.length) result.proofs = entries.map((_, index) => S.proofFor({ topic: result.topic, seq: result.sequence, entries, index }));
    localStorage.setItem(annSlot(id), JSON.stringify({ kfirst: result.announcement.kfirst, klast: result.announcement.klast }));
    return { ok: true, result };
  }
  if (r.charged === false) return { ok: false, error: `Not charged: ${r.detail}` };
  onStep("The seal refused after payment; refunding the credit");
  const refund = await refundCredit(evm, authHash, r.detail ?? "seal refused");
  return { ok: false, error: r.detail ?? "seal refused", refund };
}
