/**
 * /api/seal server side: one q-vitrn/seal@1 batch per payment.
 *
 * Check first, charge second: `precheck` verifies the request, the ML-DSA signature and the
 * limits for free. The browser then pays SEAL_PRICE_QVUSD through PQSpendGate (the same payCredit
 * path as every paid service) and calls `seal` with the side-topic receipt of that payment. This
 * function checks the receipt on the mirror (service, amount, the exact request hash, the paying
 * wallet), uses each payment once, writes the witness to the material topic and the commitment to
 * the main topic. If it refuses after payment, the browser asks /api/onboard for the automatic
 * refund, which runs at most once per payment.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { MATERIAL_TOPIC_ID, OPERATOR_ID, TOPIC_ID } from "./constants";
import * as S from "./seal-batch.mjs";
import { SEAL_MAX_FILES, SEAL_PRICE_QVUSD, SEAL_SERVICE, sealRequest, sealRequestHash } from "./seal-request";
import { rateLimit, sharedGet, sharedSet } from "./rate-limit.server";
import { deskReady } from "./desk.server";
import { LEGACY_ONBOARD_TOPICS, ONBOARD_TOPIC_ID } from "./onboard-core.mjs";
import { announceSealKey, checkAnnouncement, inOrder, knownAnnouncement, writeFrames, type Written } from "./seal-key.server";

const MIRROR = "https://testnet.mirrornode.hedera.com";
// Payment receipts: the current side topic (no admin key, 1-of-2 desk submit key), then the earlier one.
const SIDE_TOPICS = [ONBOARD_TOPIC_ID, ...LEGACY_ONBOARD_TOPICS];
const ACCT = /^0\.0\.\d{1,10}$/;
const HEX96 = /^[0-9a-f]{96}$/;
const PAY_WINDOW_SEC = 30 * 60;
const MAX_FILE_BYTES = 2 ** 50;
/** Writing time per request. A bigger batch continues in the next request (op=seal again), one root and one signature throughout. */
const WRITE_BUDGET_MS = 20_000;
const BURST = 48;
/** tools/verify.mjs reads at most 401 messages per witness range. */
const MAX_RANGE = 400;
export const SEAL_LIMITS = { perAccountPerHour: 12, maxFiles: SEAL_MAX_FILES, price: SEAL_PRICE_QVUSD, filesPerRequest: "all; witness writing continues across requests for big batches" } as const;

type Fail = { ok: false; status: number; detail: string; step?: string };
type Checked = {
  payer: string;
  n: number;
  bytes: number;
  entries: Uint8Array[];
  root: Uint8Array;
  rootHex: string;
  publicKey: Uint8Array;
  signature: Uint8Array;
  keyId: string;
  announcement: { kfirst: number; klast: number } | null;
};

function hex(v: unknown): string {
  return typeof v === "string" ? v.trim().toLowerCase().replace(/^0x/, "") : "";
}

/**
 * Validate a seal request against SEAL-SPEC rules L1-L3 and S1 (no network writes, no charge).
 * leaves: [{ length, leaf }] with leaf = SHA-384("q-vitrn/seal@1" || u64be(length) || every byte).
 */
export async function checkRequest(body: Record<string, unknown>): Promise<({ ok: true } & Checked) | Fail> {
  const payer = String(body.payer ?? "").trim();
  if (!ACCT.test(payer)) return { ok: false, status: 400, detail: "payer must be your Hedera account id (0.0.x)." };
  if (body.alg !== undefined && body.alg !== S.ALG) return { ok: false, status: 400, detail: `Only ${S.ALG} seals are accepted (see SEAL-SPEC.md).` };
  const list = Array.isArray(body.leaves) ? (body.leaves as { length?: unknown; leaf?: unknown }[]) : [];
  if (list.length < 1 || list.length > SEAL_MAX_FILES) return { ok: false, status: 400, detail: `Send 1 to ${SEAL_MAX_FILES} file leaves per batch.` };
  const entries: Uint8Array[] = [];
  let bytes = 0;
  for (let i = 0; i < list.length; i++) {
    const length = Number(list[i]?.length);
    const leafHex = hex(list[i]?.leaf);
    if (!Number.isSafeInteger(length) || length < 0 || length > MAX_FILE_BYTES || !HEX96.test(leafHex)) return { ok: false, status: 400, detail: `Leaf ${i}: send { length, leaf } with the file length in bytes and the 96-hex SHA-384 leaf.` };
    const leaf = S.fromHex(leafHex);
    const why = S.emptyCoverage(length, leaf);
    if (why) return { ok: false, status: 400, detail: `Leaf ${i} ${why}. A seal must cover every byte of a non-empty file.` };
    entries.push(S.entry(length, leaf));
    bytes += length;
  }
  let publicKey: Uint8Array;
  let signature: Uint8Array;
  try {
    publicKey = S.fromHex(hex(body.publicKeyHex));
    signature = S.fromHex(hex(body.signatureHex));
  } catch {
    return { ok: false, status: 400, detail: "publicKeyHex and signatureHex must be hex." };
  }
  if (publicKey.length !== S.PUBLIC_KEY_BYTES || signature.length !== S.SIGNATURE_BYTES) {
    return { ok: false, status: 400, detail: `${S.ALG} needs a ${S.PUBLIC_KEY_BYTES}-byte public key and a ${S.SIGNATURE_BYTES}-byte signature.` };
  }
  const root = S.merkleRoot(entries);
  const rootHex = S.toHex(root);
  if (body.root !== undefined && hex(body.root) !== rootHex) return { ok: false, status: 400, detail: "root does not match the entries (RFC 9162 tree over u64be(length) || leaf)." };
  let good = false;
  try {
    good = ml_dsa65.verify(signature, S.signedMessage({ root: rootHex, n: entries.length, bytes }), publicKey);
  } catch {
    good = false;
  }
  if (!good) return { ok: false, status: 400, detail: `The ${S.ALG} signature does not verify over q-vitrn/seal@1, the leaf count, the byte total and the root.` };
  const keyId = S.keyId(publicKey);
  // A key announcement the desk already knows (or the browser remembered and the mirror confirms) is
  // reused; otherwise the seal announces the key first, once (see seal-key.server.ts).
  let announcement: Checked["announcement"] = await knownAnnouncement(keyId);
  const ann = body.announcement as { kfirst?: unknown; klast?: unknown } | undefined;
  if (!announcement && ann && Number.isInteger(ann.kfirst) && Number.isInteger(ann.klast)) {
    const ok = await checkAnnouncement(Number(ann.kfirst), Number(ann.klast), publicKey).catch(() => false);
    announcement = ok ? { kfirst: Number(ann.kfirst), klast: Number(ann.klast) } : null;
  }
  return { ok: true, payer, n: entries.length, bytes, entries, root, rootHex, publicKey, signature, keyId, announcement };
}

export async function precheck(body: Record<string, unknown>) {
  const c = await checkRequest(body);
  if (!c.ok) return c;
  if (!deskReady()) return { ok: false as const, status: 503, detail: "The desk cannot write to the topic right now. Nothing was charged." };
  const used = (await sharedGet(`seal-rate:${c.payer}`)) as number[] | undefined;
  const recent = (used ?? []).filter((t) => Date.now() - t < 3_600_000);
  if (recent.length >= SEAL_LIMITS.perAccountPerHour) return { ok: false as const, status: 429, detail: `This account sealed ${recent.length} batches in the last hour (limit ${SEAL_LIMITS.perAccountPerHour}). Nothing was charged.` };
  const request = sealRequest({ payer: c.payer, n: c.n, bytes: c.bytes, root: c.rootHex, key: c.keyId });
  return {
    ok: true as const,
    root: c.rootHex,
    n: c.n,
    keyId: c.keyId,
    announced: c.announcement,
    request,
    requestHash: sealRequestHash(request),
    price: SEAL_PRICE_QVUSD,
    messages: (c.announcement ? 0 : Math.ceil(c.publicKey.length / S.FRAME_PAYLOAD_BYTES)) + Math.ceil(c.signature.length / S.FRAME_PAYLOAD_BYTES) + Math.ceil(c.n / S.ENTRIES_PER_FRAME) + 1,
    detail: "Signature and leaves check out. Pay, then seal.",
  };
}

async function mirrorJson(path: string): Promise<Record<string, unknown> | null> {
  const res = await fetch(`${MIRROR}${path}`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!res?.ok) return null;
  return (await res.json().catch(() => null)) as Record<string, unknown> | null;
}

/** The side-topic receipt of the payment, checked field by field. Waits for mirror lag. */
async function checkPayment(paymentSequence: string, authHash: string, requestHash: string, payer: string): Promise<{ ok: true; evm: string; spendTx: string } | Fail> {
  if (!/^[1-9]\d{0,11}$/.test(paymentSequence) || !/^[0-9a-f]{64}$/.test(authHash)) return { ok: false, status: 400, detail: "Send payment.sequence and payment.authHash from the 1 QVUSD payment." };
  let row: Record<string, unknown> | null = null;
  const isThis = (r: Record<string, unknown> | null) => {
    try {
      return Boolean(r && (JSON.parse(Buffer.from(String(r.message ?? ""), "base64").toString("utf8")) as { authHash?: string }).authHash === authHash);
    } catch {
      return false;
    }
  };
  for (let i = 0; i < 12 && !row; i++) {
    for (const topic of SIDE_TOPICS) {
      const r = await mirrorJson(`/api/v1/topics/${topic}/messages/${paymentSequence}`);
      if (isThis(r)) {
        row = r;
        break;
      }
    }
    if (!row) await new Promise((r) => setTimeout(r, 1500));
  }
  if (!row) return { ok: false, status: 402, detail: "The payment receipt is not on the mirror yet. Retry in a few seconds." };
  let note: Record<string, unknown>;
  try {
    note = JSON.parse(Buffer.from(String(row.message ?? ""), "base64").toString("utf8")) as Record<string, unknown>;
  } catch {
    return { ok: false, status: 402, detail: "That side-topic message is not a payment receipt." };
  }
  if (note.v !== "q-vitrn/spend@1" || note.authHash !== authHash) return { ok: false, status: 402, detail: "That side-topic message is not this payment." };
  if (note.service !== SEAL_SERVICE || Number(note.amount) < SEAL_PRICE_QVUSD) return { ok: false, status: 402, detail: `The payment was not ${SEAL_PRICE_QVUSD} QVUSD for the seal service.` };
  if (note.request !== requestHash) return { ok: false, status: 402, detail: "The payment authorized a different batch (request hash differs)." };
  const age = Date.now() / 1000 - Number(String(row.consensus_timestamp ?? "0").split(".")[0]);
  if (age > PAY_WINDOW_SEC) return { ok: false, status: 402, detail: "The payment is older than 30 minutes." };
  const evm = String(note.evm ?? "");
  const acct = await mirrorJson(`/api/v1/accounts/${evm}`);
  if (!acct || acct.account !== payer) return { ok: false, status: 403, detail: "The paying wallet is not the payer account in the batch." };
  return { ok: true, evm, spendTx: String(note.spendTx ?? "") };
}

const g = globalThis as typeof globalThis & { __qvSealLocks__?: Set<string> };
const locks: Set<string> = (g.__qvSealLocks__ ??= new Set());

type Job = {
  requestHash: string;
  payer: string;
  evm: string;
  spendTx: string;
  paymentSequence: string;
  ann: { kfirst: number; klast: number; announcedNow: boolean };
  written: Written[];
  restarts: number;
  startedAt: number;
  lease?: { token: string; until: number };
};
const JOB = (authHash: string) => `seal-job:${authHash}`;

type PaymentOk = { ok: true; authHash: string; evm: string; spendTx: string; sequence: string; side?: Promise<{ sequence: string; tx: string } | null> };

/** Pay inside this request: the same PQSpendGate spend as /api/onboard op=spend, checked before any charge. */
async function payHere(request: Request, c: Checked, requestHash: string, input: Record<string, unknown>): Promise<PaymentOk | (Fail & { expectedNonce?: number; charged: false })> {
  if (String(input.request ?? "") !== requestHash) return { ok: false, status: 400, charged: false, detail: "The payment signs a different request hash than this batch. Nothing was charged." };
  const { spend } = await import("./onboard.server");
  let side: Promise<{ sequence: string; tx: string } | null> | undefined;
  const r = await spend(request, { ...input, service: SEAL_SERVICE, amount: SEAL_PRICE_QVUSD, request: requestHash }, { deferSide: (p) => (side = p) });
  if (!r.ok) return { ...(r as Fail & { expectedNonce?: number }), charged: false };
  const evm = String(input.evm ?? "").toLowerCase();
  const acct = await mirrorJson(`/api/v1/accounts/${evm}`);
  if (!acct || acct.account !== c.payer) return { ok: true, authHash: String(r.authHash), evm, spendTx: String(r.spendTx), sequence: "", side, payerMismatch: true } as PaymentOk;
  return { ok: true, authHash: String(r.authHash), evm, spendTx: String(r.spendTx), sequence: "", side };
}

/** A payment made earlier: the desk's own record first (no mirror wait), else the side-topic receipt. */
async function paidBefore(c: Checked, requestHash: string, payment: { sequence?: unknown; authHash?: unknown }): Promise<PaymentOk | Fail> {
  const authHash = hex(payment.authHash);
  const { cachedSpend } = await import("./onboard.server");
  const rec = await cachedSpend(authHash);
  if (rec) {
    if (rec.service !== SEAL_SERVICE || rec.amount < SEAL_PRICE_QVUSD) return { ok: false, status: 402, detail: `The payment was not ${SEAL_PRICE_QVUSD} QVUSD for the seal service.` };
    if (rec.request !== requestHash) return { ok: false, status: 402, detail: "The payment authorized a different batch (request hash differs)." };
    if (Date.now() / 1000 - rec.at > PAY_WINDOW_SEC) return { ok: false, status: 402, detail: "The payment is older than 30 minutes." };
    const acct = await mirrorJson(`/api/v1/accounts/${rec.evm}`);
    if (!acct || acct.account !== c.payer) return { ok: false, status: 403, detail: "The paying wallet is not the payer account in the batch." };
    return { ok: true, authHash, evm: rec.evm, spendTx: rec.spendTx, sequence: String(payment.sequence ?? "") };
  }
  const paid = await checkPayment(String(payment.sequence ?? ""), authHash, requestHash, c.payer);
  if (!paid.ok) return paid;
  return { ok: true, authHash, evm: paid.evm, spendTx: paid.spendTx, sequence: String(payment.sequence ?? "") };
}

/**
 * Seal one paid batch. The first request pays (body.spend, checked before any charge) or names an
 * earlier payment (body.payment), announces the key if needed, then writes witness frames for up to
 * WRITE_BUDGET_MS. A batch that needs more time answers step "continue"; the browser sends the same
 * body with payment.authHash again and the desk carries on where it stopped. The commitment is
 * written once, after the whole witness, in a later sequence than every witness frame.
 */
export async function sealBatch(body: Record<string, unknown>, request?: Request) {
  const tStart = Date.now();
  const marks: Record<string, number> = {};
  const mark = (k: string) => (marks[k] = Date.now() - tStart);
  const c = await checkRequest(body);
  mark("checked");
  if (!c.ok) return { ...c, charged: body.payment ? undefined : false };
  const request0 = sealRequest({ payer: c.payer, n: c.n, bytes: c.bytes, root: c.rootHex, key: c.keyId });
  const requestHash = sealRequestHash(request0);
  const spendInput = body.spend as Record<string, unknown> | undefined;
  const payment = (body.payment ?? {}) as { sequence?: unknown; authHash?: unknown };
  let authHash = hex(payment.authHash);
  // A repeated spend (same signature, so the same authHash) is the same payment: answer with its
  // seal or continue its job instead of asking the browser to pay again.
  const sigHex = spendInput && typeof spendInput.signatureHex === "string" ? spendInput.signatureHex.replace(/^0x/, "") : "";
  if (!authHash && /^[0-9a-fA-F]+$/.test(sigHex) && sigHex.length % 2 === 0) {
    const replay = Buffer.from(keccak_256(Buffer.from(sigHex, "hex"))).toString("hex");
    if ((await sharedGet(`seal-paid:${replay}`)) || (await sharedGet(JOB(replay))) || (await (await import("./onboard.server")).cachedSpend(replay))) authHash = replay;
  }
  if (authHash) {
    const done = (await sharedGet(`seal-paid:${authHash}`)) as Record<string, unknown> | undefined;
    if (done && (done.root !== c.rootHex || done.n !== c.n || done.bytes !== c.bytes)) return { ok: false as const, status: 409, charged: true, authHash, detail: "That payment already sealed a different batch. One payment seals one batch." };
    if (done) return { ...done, already: true };
  }
  if (!deskReady()) return { ok: false as const, status: 503, charged: false, detail: "The desk cannot write to the topic right now. Nothing was charged." };
  if (authHash && (await sharedGet(`refunded:${authHash}`))) return { ok: false as const, status: 409, charged: false, authHash, detail: "This payment was refunded, so it cannot seal. Pay again to seal." };

  let job: Job | null = authHash ? (((await sharedGet(JOB(authHash))) as Job | undefined) ?? null) : null;
  let side: PaymentOk["side"];
  if (!job) {
    // Free checks before any charge: the hourly limit for this account.
    const used = (await sharedGet(`seal-rate:${c.payer}`)) as number[] | undefined;
    const recent = (used ?? []).filter((t) => Date.now() - t < 3_600_000);
    if (!authHash && recent.length >= SEAL_LIMITS.perAccountPerHour) return { ok: false as const, status: 429, charged: false, detail: `This account sealed ${recent.length} batches in the last hour (limit ${SEAL_LIMITS.perAccountPerHour}). Nothing was charged.` };
    let paid: PaymentOk | Fail;
    if (!authHash && spendInput && request) paid = await payHere(request, c, requestHash, spendInput);
    else if (authHash) paid = await paidBefore(c, requestHash, payment);
    else return { ok: false as const, status: 400, charged: false, detail: "Send spend (pay in this request) or payment.authHash (an earlier payment)." };
    mark("paid");
    if (!paid.ok) return paid;
    authHash = paid.authHash;
    side = paid.side;
    if ((paid as PaymentOk & { payerMismatch?: boolean }).payerMismatch) return { ok: false as const, status: 403, charged: true, authHash, detail: "The paying wallet is not the payer account in the batch. Your payment is refunded automatically." };
    const again = (await sharedGet(JOB(authHash))) as Job | undefined;
    if (again) job = again;
    else {
      const limited = await rateLimit("seal-batch", c.payer, SEAL_LIMITS.perAccountPerHour, 3_600_000);
      if (!limited.ok) return { ok: false as const, status: 429, charged: true, authHash, detail: `${limited.detail} Your payment is refunded automatically.` };
      job = { requestHash, payer: c.payer, evm: paid.evm, spendTx: paid.spendTx, paymentSequence: paid.sequence, ann: { kfirst: 0, klast: 0, announcedNow: false }, written: [], restarts: 0, startedAt: Date.now() };
    }
  }
  if (job.requestHash !== requestHash) return { ok: false as const, status: 409, charged: true, authHash, detail: "That payment belongs to a different batch." };
  if (locks.has(authHash)) return { ok: false as const, status: 409, step: "busy", charged: true, authHash, detail: "This batch is already being written. Wait a moment." };
  const token = Math.random().toString(36).slice(2);
  if (job.lease && job.lease.until > Date.now()) return { ok: false as const, status: 409, step: "busy", charged: true, authHash, detail: "This batch is being written by another request. Wait a moment." };
  locks.add(authHash);
  const t0 = Date.now();
  const budget = request ? ((await import("./onboard.server")).sealBudgetDrill(request) ?? WRITE_BUDGET_MS) : WRITE_BUDGET_MS;
  const save = async () => sharedSet(JOB(authHash), job, 2 * 3600);
  try {
    job.lease = { token, until: Date.now() + WRITE_BUDGET_MS + 30_000 };
    await save();
    if (!job.ann.kfirst) {
      const a = await announceSealKey(c.publicKey, c.announcement ?? (body.announcement as { kfirst?: unknown; klast?: unknown } | undefined));
      job.ann = { kfirst: a.kfirst, klast: a.klast, announcedNow: a.announcedNow };
      await save();
    }
    mark("key");
    const frames = [...S.sigFrames(c.root, c.signature), ...S.leafFrames(c.root, c.entries)];
    let bursts = 0; // every request writes at least one burst, so a batch always makes progress
    while (job.written.length < frames.length) {
      if (bursts > 0 && Date.now() - t0 > budget) {
        job.lease = undefined;
        await save();
        if (side) await side;
        return { ok: false as const, status: 202, step: "continue", charged: true, authHash, written: job.written.length, total: frames.length, payment: { spendTx: job.spendTx }, detail: `Wrote ${job.written.length} of ${frames.length} witness messages. Continuing.` };
      }
      const from = job.written.length;
      let burst: Written[];
      try {
        burst = await writeFrames(MATERIAL_TOPIC_ID, frames.slice(from, from + BURST));
      } catch {
        burst = await writeFrames(MATERIAL_TOPIC_ID, frames.slice(from, from + BURST)); // once more, on another node
      }
      bursts += 1;
      const seqs = [...job.written.map((w) => w.seq), ...burst.map((w) => w.seq)];
      const tooWide = seqs[seqs.length - 1] - seqs[0] > MAX_RANGE;
      if (!inOrder(seqs) || seqs[0] <= job.ann.klast || tooWide) {
        // Out of order (or the range grew past what the verifier reads): start the witness again
        // further on. The earlier frames then lie before the new range and do not count.
        job.restarts += 1;
        job.written = [];
        if (job.restarts > 3) throw new Error("the witness kept arriving out of order");
        await save();
        continue;
      }
      job.written.push(...burst);
      await save();
    }
    mark("witness");
    const first = job.written[0].seq;
    const last = job.written[job.written.length - 1].seq;
    const commitment = S.commitment({ root: c.rootHex, n: c.n, bytes: c.bytes, topic: MATERIAL_TOPIC_ID, first, last, key: c.keyId, kfirst: job.ann.kfirst, klast: job.ann.klast, sig: S.toHex(sha384(c.signature)) });
    const [main] = await writeFrames(TOPIC_ID, [S.utf8(commitment)]);
    mark("commitment");
    const sideReceipt = side ? await side : null;
    mark("sideReceipt");
    const paymentSequence = job.paymentSequence || sideReceipt?.sequence || "";
    const proofs = c.n <= 64 ? c.entries.map((_, index) => S.proofFor({ topic: TOPIC_ID, seq: main.seq, entries: c.entries, index })) : [];
    const result = {
      ok: true as const,
      sequence: String(main.seq),
      topic: TOPIC_ID,
      transactionId: main.tx,
      root: c.rootHex,
      n: c.n,
      bytes: c.bytes,
      alg: S.ALG,
      keyId: c.keyId,
      announcement: job.ann,
      material: { topic: MATERIAL_TOPIC_ID, first, last },
      commitment,
      proofs,
      proofsOmitted: proofs.length ? undefined : "computed in the browser for batches over 64 files",
      messages: job.written.length + 1 + (job.ann.announcedNow ? 2 : 0),
      requests: undefined as number | undefined,
      restarts: job.restarts,
      payment: { sequence: paymentSequence, spendTx: job.spendTx, authHash },
      timing: { thisRequestMs: Date.now() - tStart, sinceStartMs: Date.now() - job.startedAt, marks },
      detail: `Sealed ${c.n} file${c.n === 1 ? "" : "s"} with one ${S.ALG} signature at ${TOPIC_ID} #${main.seq}. Witness ${MATERIAL_TOPIC_ID} #${first}..#${last}.`,
    };
    await sharedSet(`seal-paid:${authHash}`, { ...result, proofs: [] }, 7 * 86400);
    const used = ((await sharedGet(`seal-rate:${c.payer}`)) as number[] | undefined) ?? [];
    await sharedSet(`seal-rate:${c.payer}`, [...used.filter((t) => Date.now() - t < 3_600_000), Date.now()], 3600);
    job.lease = undefined;
    await save();
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 200) : "submit failed";
    if (job) {
      job.lease = undefined;
      await save();
    }
    if (side) await side.catch(() => null);
    return { ok: false as const, status: 503, charged: true, authHash, detail: `The network did not take the seal (${msg}). Your payment is refunded automatically.` };
  } finally {
    locks.delete(authHash);
  }
}
