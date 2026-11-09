/** Browser side of /seal: leaves, signing, precheck, pay once, seal, refund once if refused. */
import * as S from "./seal-core.mjs";
import { fromHex, toHex } from "./bytes";
import { payCredit, pqKeysFor, refundCredit } from "./onboard-browser";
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

/** ML-DSA-65 uses the wallet's gate-bound key; ML-DSA-87 a second key kept in this browser. */
export function sealKeys(evm: string, profile: string): { publicKey: Uint8Array; secretKey: Uint8Array } {
  if (profile === "ML-DSA-65") return pqKeysFor(evm);
  const slot = `qvitrn.pq87.${evm.toLowerCase()}`;
  let seed = localStorage.getItem(slot);
  if (!seed || seed.length !== 64) {
    seed = toHex(crypto.getRandomValues(new Uint8Array(32)));
    localStorage.setItem(slot, seed);
  }
  return S.PROFILES["ML-DSA-87"].impl.keygen(fromHex(seed));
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
  ok: true;
  sequence: string;
  topic: string;
  transactionId: string;
  root: string;
  n: number;
  profile: string;
  keyId: string;
  announcement: { kfirst: number; klast: number; announcedNow: boolean };
  material: { topic: string; first: number; last: number };
  commitment: string;
  proofs: S.SealProof[];
  messages: number;
  payment: { sequence: string; spendTx: string; authHash: string };
  detail: string;
};

async function post<T>(body: unknown): Promise<T & { ok: boolean; detail?: string }> {
  const res = await fetch("/api/seal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(280_000) }).catch(() => null);
  if (!res) return { ok: false, detail: "The network timed out." } as T & { ok: boolean; detail?: string };
  return (await res.json().catch(() => ({ ok: false, detail: `HTTP ${res.status}` }))) as T & { ok: boolean; detail?: string };
}

export async function sealFiles(input: { evm: string; payer: string; profile: string; files: LeafFile[]; onStep: (s: string) => void }): Promise<{ ok: true; result: SealResult } | { ok: false; error: string; refund?: { ok: boolean; detail: string; refundSequence?: string; refundCreditTx?: string } }> {
  const { evm, payer, profile, files, onStep } = input;
  const keys = sealKeys(evm, profile);
  const leaves = files.map((f) => S.fromHex(f.leaf));
  const root = S.toHex(S.merkleRoot(leaves));
  onStep(`Signing the batch root with ${profile} in this browser`);
  const signature = S.PROFILES[profile].impl.sign(S.signedMessage({ profile, payer, n: leaves.length, root }), keys.secretKey);
  const id = S.keyId(profile, keys.publicKey);
  const body = { payer, profile, leaves: files.map((f) => f.leaf), root, publicKeyHex: toHex(keys.publicKey), signatureHex: toHex(signature), announcement: readAnnouncement(id) };
  onStep("Checking the batch before any charge (free)");
  const pre = await post<{ requestHash?: string }>({ op: "precheck", ...body });
  if (!pre.ok) return { ok: false, error: `Not charged: ${pre.detail}` };
  const request = sealRequest({ payer, profile, n: leaves.length, root, key: id });
  if (pre.requestHash !== sealRequestHash(request)) return { ok: false, error: "Not charged: the desk computed a different request hash." };
  onStep(`Paying ${SEAL_PRICE_QVUSD} QVUSD credit for the whole batch (lattice-signed)`);
  const pay = await payCredit(evm, SEAL_SERVICE, request, SEAL_PRICE_QVUSD);
  onStep("Paid. Writing the witness and the commitment (about 1 s per message)");
  let r = await post<SealResult>({ op: "seal", ...body, payment: { sequence: pay.sequence, authHash: pay.authHash } });
  for (let i = 0; !r.ok && i < 2 && /not on the mirror yet|already sealing/.test(r.detail ?? ""); i++) {
    await new Promise((res) => setTimeout(res, 4000));
    r = await post<SealResult>({ op: "seal", ...body, payment: { sequence: pay.sequence, authHash: pay.authHash } });
  }
  if (r.ok) {
    localStorage.setItem(annSlot(id), JSON.stringify({ kfirst: r.announcement.kfirst, klast: r.announcement.klast }));
    return { ok: true, result: r as SealResult };
  }
  onStep("The seal refused after payment; refunding the credit");
  const refund = await refundCredit(evm, pay.authHash, r.detail ?? "seal refused");
  return { ok: false, error: r.detail ?? "seal refused", refund };
}
