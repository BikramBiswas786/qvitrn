/**
 * Material-topic writer for q-vitrn/seal@1 (server only).
 *
 * Pipelined writes: every frame of one object is sent, one after another, to the same consensus
 * node, waiting only for that node's precheck answer (not for consensus) before sending the next.
 * A node orders the transactions it receives into its events in arrival order, and consensus keeps
 * a node's own events in order, so the frames reach consensus in the order they were sent. The
 * receipts are then read in parallel and the order is checked against them; if it ever differs, the
 * caller writes the object again (a fresh range), so a witness is never left out of order.
 *
 * Key announcements: one per key. The desk remembers where each key was announced (Runtime Cache),
 * announces a new wallet's key right after setup, and never announces a key while another
 * announcement of it is running, so a key cannot reappear inside a seal's witness range.
 */
import * as S from "./seal-batch.mjs";
import { MATERIAL_TOPIC_ID, OPERATOR_ID } from "./constants";
import { sharedGet, sharedSet } from "./rate-limit.server";

type Sdk = typeof import("@hiero-ledger/sdk");
type Client = InstanceType<Sdk["Client"]>;
const MIRROR = "https://testnet.mirrornode.hedera.com";

import { KEY_FAILED, markOperatorDown, operatorUsable, primaryDesk } from "./desk.server";

const g = globalThis as typeof globalThis & { __qvSealClient__?: Client; __qvKeyFlights__?: Map<string, Promise<Announcement>> };
const flights: Map<string, Promise<Announcement>> = (g.__qvKeyFlights__ ??= new Map());

export type Announcement = { kfirst: number; klast: number; announcedNow: boolean; txs?: string[] };
export type Written = { seq: number; tx: string; ts: string };

/** The desk client for topic writes: the operator while it works, else the backup desk (1-of-2 submit keys). */
export async function sealClient(): Promise<{ sdk: Sdk; c: Client }> {
  const { sdk, c } = await primaryDesk();
  return { sdk, c };
}

/** Testnet consensus nodes this client knows, as account id strings. */
function nodes(c: Client): string[] {
  const ids = Object.values(c.network as Record<string, { toString(): string }>).map((a) => a.toString());
  return [...new Set(ids)];
}

/**
 * Send frames in order to one node, then read every receipt. Returns one entry per frame, in the
 * order sent. Throws if the network refuses a frame (the caller then writes the object again).
 */
export async function writeFrames(topic: string, frames: Uint8Array[], opts: { node?: string } = {}): Promise<Written[]> {
  try {
    return await writeFramesOnce(topic, frames, opts);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!KEY_FAILED.test(msg) || !operatorUsable()) throw err;
    // The operator's signature or balance was refused: nothing was written. Use the backup desk.
    markOperatorDown(msg);
    return writeFramesOnce(topic, frames, opts);
  }
}

async function writeFramesOnce(topic: string, frames: Uint8Array[], opts: { node?: string } = {}): Promise<Written[]> {
  const { sdk, c } = await sealClient();
  const list = nodes(c);
  const node = sdk.AccountId.fromString(opts.node ?? list[Math.floor(Math.random() * list.length)]);
  const payer = c.operatorAccountId!;
  const sent: { resp: Awaited<ReturnType<InstanceType<Sdk["TopicMessageSubmitTransaction"]>["execute"]>>; id: string }[] = [];
  for (const f of frames) {
    const id = sdk.TransactionId.generate(payer);
    const tx = new sdk.TopicMessageSubmitTransaction().setTopicId(topic).setMessage(Buffer.from(f)).setNodeAccountIds([node]).setTransactionId(id);
    const resp = await tx.execute(c);
    sent.push({ resp, id: id.toString() });
  }
  const out: Written[] = new Array(sent.length);
  for (let i = 0; i < sent.length; i += 40) {
    await Promise.all(
      sent.slice(i, i + 40).map(async (s, j) => {
        const rc = await s.resp.getReceipt(c);
        if (rc.status.toString() !== "SUCCESS" || !rc.topicSequenceNumber) throw new Error(`frame ${i + j}: ${rc.status.toString()}`);
        out[i + j] = { seq: Number(rc.topicSequenceNumber.toString()), tx: s.id, ts: "" };
      }),
    );
  }
  return out;
}

/** True when the sequences of one object's frames rise with the frame index (what CHUNK_ORDER needs). */
export function inOrder(seqs: number[]): boolean {
  for (let i = 1; i < seqs.length; i++) if (!(seqs[i] > seqs[i - 1])) return false;
  return true;
}

const KEY_SLOT = (keyId: string) => `seal-key:${MATERIAL_TOPIC_ID}:${keyId}`;
const gk = globalThis as typeof globalThis & { __qvKeyMem__?: Map<string, { kfirst: number; klast: number }> };
const keyMemory: Map<string, { kfirst: number; klast: number }> = (gk.__qvKeyMem__ ??= new Map());
async function remember(keyId: string, a: { kfirst: number; klast: number }) {
  keyMemory.set(KEY_SLOT(keyId), a);
  await sharedSet(KEY_SLOT(keyId), a, 30 * 86400);
}

/** Where this key was announced, if the desk knows. Entries are written only by the desk itself. */
export async function knownAnnouncement(keyId: string): Promise<{ kfirst: number; klast: number } | null> {
  const v = keyMemory.get(KEY_SLOT(keyId)) ?? ((await sharedGet(KEY_SLOT(keyId)).catch(() => undefined)) as { kfirst?: number; klast?: number } | undefined);
  return v && Number.isInteger(v.kfirst) && Number.isInteger(v.klast) ? { kfirst: Number(v.kfirst), klast: Number(v.klast) } : null;
}

/**
 * Check an announcement range the browser remembered, with the verifier's own rule (K1): the key
 * frames sit at kfirst..klast in order, the range starts and ends on them, and they rebuild the key.
 * Unrelated messages in between are allowed, as in tools/verify.mjs.
 */
export async function checkAnnouncement(kfirst: number, klast: number, publicKey: Uint8Array): Promise<boolean> {
  if (!Number.isInteger(kfirst) || !Number.isInteger(klast) || kfirst < 1 || klast < kfirst || klast - kfirst > 60) return false;
  const res = await fetch(`${MIRROR}/api/v1/topics/${MATERIAL_TOPIC_ID}/messages?sequencenumber=gte:${kfirst}&sequencenumber=lte:${klast}&limit=100&order=asc`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!res?.ok) return false;
  const rows = (((await res.json().catch(() => null)) as { messages?: { sequence_number: number; message: string }[] } | null)?.messages ?? []).filter((r) => r.sequence_number >= kfirst && r.sequence_number <= klast);
  if (rows.length !== klast - kfirst + 1) return false;
  const tag = S.keyId(publicKey).slice(0, 8);
  const mine = rows
    .map((r) => ({ seq: r.sequence_number, f: S.parseFrame(new Uint8Array(Buffer.from(r.message, "base64"))) }))
    .filter((x) => x.f && x.f.kind === S.KIND.key && x.f.tag === tag);
  if (!mine.length || mine[0].seq !== kfirst || mine[mine.length - 1].seq !== klast) return false;
  if (!mine.every((x, i) => x.f!.index === i && x.f!.total === mine.length)) return false;
  const bytes = S.concat(...mine.map((x) => x.f!.payload));
  return bytes.length === publicKey.length && bytes.every((b: number, i: number) => b === publicKey[i]);
}

/**
 * Announce a key once: reuse a known announcement, else write the K frames back to back (one node,
 * pipelined) and remember the range. Parallel callers for the same key share one announcement.
 */
export async function announceSealKey(publicKey: Uint8Array, hint?: { kfirst?: unknown; klast?: unknown } | null): Promise<Announcement> {
  const keyId = S.keyId(publicKey);
  const known = await knownAnnouncement(keyId);
  if (known) return { ...known, announcedNow: false };
  if (hint && Number.isInteger(hint.kfirst) && Number.isInteger(hint.klast) && (await checkAnnouncement(Number(hint.kfirst), Number(hint.klast), publicKey))) {
    const a = { kfirst: Number(hint.kfirst), klast: Number(hint.klast) };
    await remember(keyId, a);
    return { ...a, announcedNow: false };
  }
  const running = flights.get(keyId);
  if (running) return running;
  const p = (async () => {
    // Another instance may be announcing this key right now: a short claim in the shared cache.
    const token = Math.random().toString(36).slice(2);
    const pending = (await sharedGet(`seal-key-pending:${keyId}`).catch(() => undefined)) as { token: string; at: number } | undefined;
    if (pending && Date.now() - pending.at < 45_000) {
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const k = await knownAnnouncement(keyId);
        if (k) return { ...k, announcedNow: false };
      }
    }
    await sharedSet(`seal-key-pending:${keyId}`, { token, at: Date.now() }, 60);
    for (let attempt = 0; attempt < 3; attempt++) {
      const w = await writeFrames(MATERIAL_TOPIC_ID, S.keyFrames(publicKey));
      const seqs = w.map((x) => x.seq);
      if (!inOrder(seqs)) continue; // write it again further on; the earlier frames are outside the new range
      const a = { kfirst: seqs[0], klast: seqs[seqs.length - 1] };
      await remember(keyId, a);
      return { ...a, announcedNow: true, txs: w.map((x) => x.tx) };
    }
    throw new Error("the key announcement kept arriving out of order");
  })();
  flights.set(keyId, p);
  try {
    return await p;
  } finally {
    flights.delete(keyId);
  }
}
