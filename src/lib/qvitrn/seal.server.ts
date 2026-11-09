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
import { MATERIAL_TOPIC_ID, OPERATOR_ID, TOPIC_ID } from "./constants";
import * as S from "./seal-core.mjs";
import { SEAL_MAX_FILES, SEAL_PRICE_QVUSD, SEAL_SERVICE, sealRequest, sealRequestHash } from "./seal-request";
import { rateLimit, sharedGet, sharedSet } from "./rate-limit.server";

const MIRROR = "https://testnet.mirrornode.hedera.com";
const SIDE_TOPIC = "0.0.11380093";
const ACCT = /^0\.0\.\d{1,10}$/;
const HEX96 = /^[0-9a-f]{96}$/;
const PAY_WINDOW_SEC = 30 * 60;
export const SEAL_LIMITS = { perAccountPerHour: 12, maxFiles: SEAL_MAX_FILES, price: SEAL_PRICE_QVUSD } as const;

type Fail = { ok: false; status: number; detail: string; step?: string };
type Checked = {
  payer: string;
  profile: string;
  n: number;
  leaves: Uint8Array[];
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

/** Validate a seal request and its ML-DSA signature. No network writes, no charge. */
export async function checkRequest(body: Record<string, unknown>): Promise<({ ok: true } & Checked) | Fail> {
  const payer = String(body.payer ?? "").trim();
  const profile = String(body.profile ?? S.DEFAULT_PROFILE);
  if (!ACCT.test(payer)) return { ok: false, status: 400, detail: "payer must be your Hedera account id (0.0.x)." };
  const prof = S.PROFILES[profile];
  if (!prof) return { ok: false, status: 400, detail: "profile is ML-DSA-65 (default) or ML-DSA-87." };
  const raw = Array.isArray(body.leaves) ? body.leaves.map(hex) : [];
  if (raw.length < 1 || raw.length > SEAL_MAX_FILES) return { ok: false, status: 400, detail: `Send 1 to ${SEAL_MAX_FILES} file leaves per batch.` };
  if (!raw.every((l) => HEX96.test(l))) return { ok: false, status: 400, detail: "Each leaf is SHA-384 hex of domain || length || file bytes." };
  const leaves = raw.map((l) => S.fromHex(l));
  for (let i = 0; i < leaves.length; i++) {
    const why = S.emptyCoverage(leaves[i]);
    if (why) return { ok: false, status: 400, detail: `Leaf ${i}: ${why}. A seal must cover every byte of a non-empty file.` };
  }
  let publicKey: Uint8Array;
  let signature: Uint8Array;
  try {
    publicKey = S.fromHex(hex(body.publicKeyHex));
    signature = S.fromHex(hex(body.signatureHex));
  } catch {
    return { ok: false, status: 400, detail: "publicKeyHex and signatureHex must be hex." };
  }
  if (publicKey.length !== prof.publicKeyBytes || signature.length !== prof.signatureBytes) {
    return { ok: false, status: 400, detail: `${profile} needs a ${prof.publicKeyBytes}-byte public key and a ${prof.signatureBytes}-byte signature.` };
  }
  const root = S.merkleRoot(leaves);
  const rootHex = S.toHex(root);
  if (body.root !== undefined && hex(body.root) !== rootHex) return { ok: false, status: 400, detail: "root does not match the leaves (RFC 9162 tree, 0x00 leaf / 0x01 node prefixes)." };
  const msg = S.signedMessage({ profile, payer, n: leaves.length, root: rootHex });
  let good = false;
  try {
    good = prof.impl.verify(signature, msg, publicKey);
  } catch {
    good = false;
  }
  if (!good) return { ok: false, status: 400, detail: `The ${profile} signature does not verify over q-vitrn/seal@1, payer, leaf count and root.` };
  const keyId = S.keyId(profile, publicKey);
  let announcement: Checked["announcement"] = null;
  const ann = body.announcement as { kfirst?: unknown; klast?: unknown } | undefined;
  if (ann && Number.isInteger(ann.kfirst) && Number.isInteger(ann.klast)) {
    try {
      await S.readKeyAnnouncement(S.mirrorClient(MIRROR), MATERIAL_TOPIC_ID, Number(ann.kfirst), Number(ann.klast), profile, keyId);
      announcement = { kfirst: Number(ann.kfirst), klast: Number(ann.klast) };
    } catch {
      announcement = null; // not usable: the seal call announces the key again first
    }
  }
  return { ok: true, payer, profile, n: leaves.length, leaves, root, rootHex, publicKey, signature, keyId, announcement };
}

export async function precheck(body: Record<string, unknown>) {
  const c = await checkRequest(body);
  if (!c.ok) return c;
  if (!process.env.HEDERA_OPERATOR_KEY) return { ok: false as const, status: 503, detail: "The desk cannot write to the topic right now. Nothing was charged." };
  const used = (await sharedGet(`seal-rate:${c.payer}`)) as number[] | undefined;
  const recent = (used ?? []).filter((t) => Date.now() - t < 3_600_000);
  if (recent.length >= SEAL_LIMITS.perAccountPerHour) return { ok: false as const, status: 429, detail: `This account sealed ${recent.length} batches in the last hour (limit ${SEAL_LIMITS.perAccountPerHour}). Nothing was charged.` };
  const request = sealRequest({ payer: c.payer, profile: c.profile, n: c.n, root: c.rootHex, key: c.keyId });
  return {
    ok: true as const,
    root: c.rootHex,
    n: c.n,
    keyId: c.keyId,
    announced: c.announcement,
    request,
    requestHash: sealRequestHash(request),
    price: SEAL_PRICE_QVUSD,
    messages: (c.announcement ? 0 : Math.ceil(c.publicKey.length / S.FRAME_PAYLOAD_BYTES)) + Math.ceil(c.signature.length / S.FRAME_PAYLOAD_BYTES) + Math.ceil(c.n / S.LEAVES_PER_FRAME) + 1,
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
  for (let i = 0; i < 12 && !row; i++) {
    row = await mirrorJson(`/api/v1/topics/${SIDE_TOPIC}/messages/${paymentSequence}`);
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

export async function sealBatch(body: Record<string, unknown>) {
  const c = await checkRequest(body);
  if (!c.ok) return c;
  const payment = (body.payment ?? {}) as { sequence?: unknown; authHash?: unknown };
  const authHash = hex(payment.authHash);
  const request = sealRequest({ payer: c.payer, profile: c.profile, n: c.n, root: c.rootHex, key: c.keyId });
  const requestHash = sealRequestHash(request);
  const done = (await sharedGet(`seal-paid:${authHash}`)) as Record<string, unknown> | undefined;
  if (done) return { ...done, already: true };
  if (locks.has(authHash)) return { ok: false as const, status: 409, detail: "This payment is already sealing. Wait a moment.", step: "busy" };
  locks.add(authHash);
  try {
    const paid = await checkPayment(String(payment.sequence ?? ""), authHash, requestHash, c.payer);
    if (!paid.ok) return paid;
    const limited = await rateLimit("seal-batch", c.payer, SEAL_LIMITS.perAccountPerHour, 3_600_000);
    if (!limited.ok) return { ok: false as const, status: 429, detail: limited.detail };
    const raw = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
    if (!raw) return { ok: false as const, status: 503, detail: "Operator key not loaded." };
    const sdk = await import("@hiero-ledger/sdk");
    const client = sdk.Client.forTestnet();
    client.setOperator(sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID), sdk.PrivateKey.fromStringECDSA(raw.length > 64 ? raw.slice(-64) : raw));
    client.setDefaultMaxTransactionFee(new sdk.Hbar(2));
    const txs: string[] = [];
    const submit = async (topic: string, bytes: Uint8Array) => {
      for (let attempt = 0; ; attempt++) {
        try {
          const tx = await new sdk.TopicMessageSubmitTransaction().setTopicId(topic).setMessage(Buffer.from(bytes)).execute(client);
          const rc = await tx.getReceipt(client);
          if (rc.status.toString() !== "SUCCESS" || !rc.topicSequenceNumber) throw new Error(rc.status.toString());
          txs.push(tx.transactionId.toString());
          return { seq: Number(rc.topicSequenceNumber.toString()), tx: tx.transactionId.toString() };
        } catch (err) {
          if (attempt >= 2) throw err;
          await new Promise((r) => setTimeout(r, 1200));
        }
      }
    };
    try {
      let ann = c.announcement;
      let announcedNow = false;
      if (!ann) {
        const seqs: number[] = [];
        for (const f of S.keyFrames(c.profile, c.publicKey)) seqs.push((await submit(MATERIAL_TOPIC_ID, f)).seq);
        ann = { kfirst: seqs[0], klast: seqs[seqs.length - 1] };
        announcedNow = true;
      }
      const seqs: number[] = [];
      for (const f of [...S.sigFrames(c.root, c.signature), ...S.leafFrames(c.root, c.leaves)]) seqs.push((await submit(MATERIAL_TOPIC_ID, f)).seq);
      const commitment = S.commitment({
        profile: c.profile,
        root: c.rootHex,
        n: c.n,
        payer: c.payer,
        mat: MATERIAL_TOPIC_ID,
        first: seqs[0],
        last: seqs[seqs.length - 1],
        key: c.keyId,
        kfirst: ann.kfirst,
        klast: ann.klast,
        sig: S.toHex(sha384(c.signature)),
      });
      const main = await submit(TOPIC_ID, S.utf8(commitment));
      const proofs = c.leaves.map((_, index) => S.proofFor({ topic: TOPIC_ID, seq: main.seq, leaves: c.leaves, index }));
      const result = {
        ok: true as const,
        sequence: String(main.seq),
        topic: TOPIC_ID,
        transactionId: main.tx,
        root: c.rootHex,
        n: c.n,
        profile: c.profile,
        keyId: c.keyId,
        announcement: { ...ann, announcedNow },
        material: { topic: MATERIAL_TOPIC_ID, first: seqs[0], last: seqs[seqs.length - 1] },
        commitment,
        proofs,
        messages: txs.length,
        payment: { sequence: String(payment.sequence), spendTx: paid.spendTx, authHash },
        detail: `Sealed ${c.n} file${c.n === 1 ? "" : "s"} with one ${c.profile} signature at ${TOPIC_ID} #${main.seq}. Witness ${MATERIAL_TOPIC_ID} #${seqs[0]}..#${seqs[seqs.length - 1]}.`,
      };
      await sharedSet(`seal-paid:${authHash}`, result, 7 * 86400);
      const used = ((await sharedGet(`seal-rate:${c.payer}`)) as number[] | undefined) ?? [];
      await sharedSet(`seal-rate:${c.payer}`, [...used.filter((t) => Date.now() - t < 3_600_000), Date.now()], 3600);
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 200) : "submit failed";
      return { ok: false as const, status: 503, detail: `The network did not take the seal (${msg}). Your payment is refunded automatically.`, partial: txs };
    } finally {
      client.close();
    }
  } finally {
    locks.delete(authHash);
  }
}
