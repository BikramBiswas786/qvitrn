import { createFileRoute } from "@tanstack/react-router";
import { OPERATOR_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { recoverPersonalSign } from "@/lib/qvitrn/payer";
import { HEDERA_FILE_MAX, VAULT_CHUNK_BYTES, VAULT_DESK_COPY_MAX, VAULT_HTTP_BODY_MAX, VAULT_MAX_PLAIN, VAULT_VERSION, b64ToBytes, packSha384, predicateCanonical, sha384Hex, verifyPredicate, vaultStoreMessage } from "@/lib/qvitrn/vault-core.mjs";
import { findVaultPayment, scanVaultNotes } from "@/lib/qvitrn/vault-pay.mjs";
import { clientIp, rateLimit } from "@/lib/qvitrn/rate-limit.server";
import { makeSerial, makeUnseen, singleFlight } from "@/lib/qvitrn/read-flight.mjs";

const HOUR = 3600_000;
const DAY = 86_400_000;

/** 429 with Retry-After, from a rateLimit refusal. */
function limited(r: { retryAfterSec: number; detail: string }) {
  return new Response(JSON.stringify({ ok: false, retry: false, detail: r.detail }), {
    status: 429,
    headers: { "content-type": "application/json", "cache-control": "no-store", "retry-after": String(r.retryAfterSec) },
  });
}

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

/**
 * A complete vault package on Hedera never changes (finish removes the file key), so a successful read is
 * cached by the CDN. Repeat reads of the same id then cost the desk nothing, across every function instance.
 */
function packageJson(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "public, max-age=3600",
      "cdn-cache-control": "public, max-age=604800",
      "vercel-cdn-cache-control": "public, max-age=604800",
    },
  });
}

type ReadOutcome = { status: number; body: Record<string, unknown> };

/** A desk file that is not a whole vault package; kept 10 minutes so repeat reads do not each pay a query. */
function notPackageJson(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 400,
    headers: { "content-type": "application/json", "cache-control": "no-store", "cdn-cache-control": "public, max-age=600", "vercel-cdn-cache-control": "public, max-age=600" },
  });
}

async function mirrorJson(path: string): Promise<Record<string, unknown> | null> {
  const res = await fetch(`${MIRROR}${path}`, { signal: AbortSignal.timeout(12_000) }).catch(() => null);
  if (!res) return { __error: 0 };
  if (res.status === 404) return null;
  if (!res.ok) return { __error: res.status };
  return (await res.json()) as Record<string, unknown>;
}

const g = globalThis as typeof globalThis & {
  __qvVaultNotes__?: Map<string, unknown>;
  __qvVaultReads__?: Map<string, { at: number; body: Record<string, unknown> }>;
  __qvVaultReadsInFlight__?: Map<string, Promise<ReadOutcome>>;
};
const noteCache: Map<string, unknown> = (g.__qvVaultNotes__ ??= new Map());
const readCache: Map<string, { at: number; body: Record<string, unknown> }> = (g.__qvVaultReads__ ??= new Map());
/** One paid FileContentsQuery per file id at a time in this instance; parallel requests share it. */
const readsInFlight: Map<string, Promise<ReadOutcome>> = (g.__qvVaultReadsInFlight__ ??= new Map());
/** Paid reads run one at a time in this instance, and its own not-yet-mirrored reads count toward the cap. */
const paidRead = makeSerial();
const unseenReads = makeUnseen(90_000);

function cachedRead(file: string): ReadOutcome | null {
  const hit = readCache.get(file);
  if (!hit) return null;
  const age = Date.now() - hit.at;
  if (hit.body.ok === false) return age < 10 * 60_000 ? { status: 400, body: hit.body } : null;
  return age < 6 * HOUR ? { status: 200, body: hit.body } : null;
}

function readResponse(out: ReadOutcome) {
  if (out.status === 200) return packageJson(out.body);
  if (out.status === 400) return notPackageJson(out.body);
  return json(out.body, out.status);
}

/** The paid part of a read: re-check the cache, the mirror-counted cap plus unseen reads, then one FileContentsQuery. */
async function readPaid(file: string): Promise<ReadOutcome> {
  const again = cachedRead(file);
  if (again) return again;
  const { vaultReadGate } = await import("@/lib/qvitrn/vault-guard.server");
  const readGate = await vaultReadGate(unseenReads.count());
  if (!readGate.ok) return { status: readGate.status, body: { ok: false, retry: false, detail: readGate.detail } };
  const { readPackageFile } = await import("@/lib/qvitrn/vault-ledger.mjs");
  unseenReads.add();
  const read = await readPackageFile(file);
  if (!read.ok) {
    readCache.set(file, { at: Date.now(), body: { ...read, ok: false } });
    return { status: 400, body: { ...read } };
  }
  const body = {
    ok: true,
    file,
    pack: read.pack,
    bytes: read.bytes,
    packSha384: read.packSha384,
    source: read.source,
    mirrorRest: false,
    mirrorFileRoute: 404,
    retrieval: "FileContentsQuery",
    mirrorNote: "The public mirror route /api/v1/files/{id} returns 404. Hedera does not serve file bytes there. These bytes are a FileContentsQuery.",
  };
  if (read.bytes <= 1_100_000) {
    readCache.set(file, { at: Date.now(), body });
    if (readCache.size > 40) readCache.delete(readCache.keys().next().value as string);
  }
  return { status: 200, body };
}

/** A finished note names this payment (stored), or a FILECREATE claim names it for another package (used). */
async function paymentUsed(ids: string[], packSha: string): Promise<string | { file: string; detail: string } | null> {
  const file = await scanVaultNotes(mirrorJson, TOPIC_ID, ids, { cache: noteCache, pageLimit: 80 });
  if (file) return String(file);
  const { claimedElsewhere } = await import("@/lib/qvitrn/vault-guard.server");
  return claimedElsewhere(ids, packSha);
}

/** Only files this desk wrote as vault packages are read with the operator's query payment. */
async function isVaultFile(fileId: string): Promise<boolean | null> {
  const { operatorFile } = await import("@/lib/qvitrn/vault-guard.server");
  return operatorFile(fileId);
}

type Paid = { ok: true; payTx: string; at: number } | { ok: false; retry: boolean; detail: string; file?: string };

async function checkPayment(payer: string, payHash: string, packSha: string, paySignature: string, allowFallback: boolean, windowSec: number, notBefore: number): Promise<Paid> {
  const recovered = recoverPersonalSign(vaultStoreMessage(packSha), paySignature);
  if (!recovered) return { ok: false as const, retry: false, detail: "The store signature did not recover. Sign the package hash in the wallet." };
  const account = (await mirrorJson(`/accounts/${payer}`)) as { evm_address?: string; __error?: number } | null;
  if (account?.__error) return { ok: false as const, retry: true, detail: "The mirror did not answer. Wait a few seconds and check again. Do not pay again." };
  if (!account?.evm_address || account.evm_address.toLowerCase() !== recovered.toLowerCase()) {
    return { ok: false as const, retry: false, detail: "The wallet that signed is not this account." };
  }
  const found = await findVaultPayment({
    payer,
    evm: recovered,
    payHash,
    allowFallback,
    windowSec,
    notBefore,
    mirror: mirrorJson,
    isUsed: (ids: string[]) => paymentUsed(ids, packSha),
  });
  if (!found.ok) return found as Paid;
  return { ok: true, payTx: String(found.payTx ?? ""), at: Number(found.at ?? 0) };
}

export const Route = createFileRoute("/api/vault")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const file = url.searchParams.get("file") ?? "";
        const ip = clientIp(request);
        if (url.searchParams.has("copy")) {
          const lim = await rateLimit("vault-copy", ip, 120, HOUR);
          if (!lim.ok) return limited(lim);
          const { vaultCopyGate } = await import("@/lib/qvitrn/vault-guard.server");
          const gate = await vaultCopyGate(Number(url.searchParams.get("copy")) || 0);
          return json({ ok: true, ...gate });
        }
        if (!file) {
          return json({
            ok: true,
            v: VAULT_VERSION,
            kem: "ML-KEM-768+X25519",
            cipher: "AES-256-GCM",
            sig: "ML-DSA-65+SLH-DSA-SHA2-128s",
            maxPlainBytes: VAULT_MAX_PLAIN,
            hederaFileMax: HEDERA_FILE_MAX,
            chunkBytes: VAULT_CHUNK_BYTES,
            httpBodyMax: VAULT_HTTP_BODY_MAX,
            storeHbar: 1,
            deskCopyMax: VAULT_DESK_COPY_MAX,
            operator: OPERATOR_ID,
            topic: TOPIC_ID,
            not: ["file storage of the plaintext", "homomorphic use of the sealed file", "a ZK decryption", "a replacement for the Hedera account key"],
          });
        }
        if (!/^0\.0\.[1-9]\d*$/.test(file)) return json({ ok: false, detail: "File id must look like 0.0.123." }, 400);
        // One URL per file, so the CDN copy cannot be skipped with an extra query parameter.
        if ([...url.searchParams.keys()].some((k) => k !== "file") || url.searchParams.getAll("file").length !== 1) {
          return json({ ok: false, detail: "Send only ?file=0.0.123." }, 400);
        }
        const cached = cachedRead(file);
        if (cached) return readResponse(cached);
        const pending = readsInFlight.get(file);
        if (pending) return readResponse(await pending);
        const lim = await rateLimit("vault-file", ip, 30, HOUR);
        if (!lim.ok) return limited(lim);
        const all = await rateLimit("vault-file-all", "all", 400, HOUR);
        if (!all.ok) return limited(all);
        const known = await isVaultFile(file);
        if (known === null) return json({ ok: false, retry: true, detail: "The mirror did not answer. Try again in a few seconds." }, 503);
        if (!known) return json({ ok: false, detail: "That file id is not a vault package this desk wrote. The desk pays for each file read, so it reads only its own vault files." }, 404);
        // Registered synchronously inside singleFlight: requests that got here in parallel share one paid read.
        return readResponse(await singleFlight(readsInFlight, file, () => paidRead(() => readPaid(file))));
      },
      POST: async ({ request }) => {
        if (Number(request.headers.get("content-length") ?? 0) > VAULT_HTTP_BODY_MAX) return json({ ok: false, detail: "Body too large." }, 413);
        const ip = clientIp(request);
        const postLimit = await rateLimit("vault-post", ip, 240, HOUR);
        if (!postLimit.ok) return limited(postLimit);
        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return json({ ok: false, detail: "Send JSON." }, 400);
        }
        if (body.kemSecretKey || body.dsaSecretKey || body.xSecretKey || body.slhSecretKey) return json({ ok: false, detail: "Do not send a secret key." }, 400);
        const op = String(body.op ?? "");
        if (op === "begin" || op === "append" || op === "finish") {
          const payer = String(body.payer ?? "");
          const payHash = String(body.payHash ?? "");
          const paySignature = String(body.paySignature ?? "");
          const sha = String(body.packSha ?? "");
          const allowFallback = body.allowFallback === true;
          const windowSec = Math.min(72 * 3600, Math.max(0, Number(body.windowSec ?? 0) || 0));
          const notBefore = Math.min(4_000_000_000, Math.max(0, Number(body.notBefore ?? 0) || 0));
          const paid = await checkPayment(payer, payHash, sha, paySignature, allowFallback, windowSec, notBefore);
          if (!paid.ok) return json(paid, paid.retry ? 202 : 402);
          const payTx = paid.payTx;
          if (op === "begin") {
            const beginLimit = await rateLimit("vault-begin", ip, 20, HOUR);
            if (!beginLimit.ok) return limited(beginLimit);
            const { claimVaultBegin, rememberFileClaim } = await import("@/lib/qvitrn/vault-guard.server");
            const claim = await claimVaultBegin({ payTx, payHash, payAt: paid.at, packSha: sha, bytes: Number(body.bytes) });
            if (!claim.ok) return json(claim, claim.status);
            if (claim.existing) {
              const { vaultFileSize } = await import("@/lib/qvitrn/vault-ledger.mjs");
              const resumed = await vaultFileSize(claim.existing, sha);
              return json({ ...resumed, resumed: true, payTx }, resumed.ok ? 200 : 409);
            }
            const { beginVaultFile } = await import("@/lib/qvitrn/vault-ledger.mjs");
            const started = await beginVaultFile(sha, claim.memo);
            if (started.ok && started.fileId) await rememberFileClaim(started.fileId, claim.memo);
            return json({ ...started, payTx }, started.ok ? 200 : 400);
          }
          const fileId = String(body.fileId ?? "");
          if (!/^0\.0\.[1-9]\d*$/.test(fileId)) return json({ ok: false, detail: "File id must look like 0.0.123." }, 400);
          if (op === "append") {
            let chunk: Uint8Array;
            try {
              chunk = b64ToBytes(String(body.chunkB64 ?? ""));
            } catch (err) {
              return json({ ok: false, detail: err instanceof Error ? err.message : "Bad chunk." }, 400);
            }
            if (chunk.length > VAULT_CHUNK_BYTES) return json({ ok: false, detail: `Chunk is over ${VAULT_CHUNK_BYTES} bytes.` }, 413);
            const { vaultAppendGate } = await import("@/lib/qvitrn/vault-guard.server");
            const gate = await vaultAppendGate({ fileId, payTx, payHash, size: Number(body.offset), chunkLength: chunk.length });
            if (!gate.ok) return json(gate, gate.status);
            const { appendVaultChunk } = await import("@/lib/qvitrn/vault-ledger.mjs");
            const appended = await appendVaultChunk(fileId, sha, Number(body.offset), chunk, gate.max);
            return json(appended, appended.ok ? 200 : 400);
          }
          const { vaultAppendGate } = await import("@/lib/qvitrn/vault-guard.server");
          const owns = await vaultAppendGate({ fileId, payTx, payHash, size: 0, chunkLength: 0, finishing: true });
          if (!owns.ok) return json(owns, owns.status);
          const { finishVaultFile, anchorVaultNote } = await import("@/lib/qvitrn/vault-ledger.mjs");
          const finished = (await finishVaultFile(fileId, sha)) as {
            ok?: boolean;
            detail?: string;
            fileId?: string;
            name?: string;
            plainBytes?: number;
            plainSha384?: string;
            packSha384?: string;
            frozen?: boolean;
            bytes?: number;
          };
          if (!finished.ok || !finished.fileId) return json({ ok: false, detail: finished.detail || "The file did not finish." }, 400);
          const note = {
            v: VAULT_VERSION,
            file: finished.fileId,
            name: String(finished.name ?? "").slice(0, 80),
            plainBytes: finished.plainBytes,
            plainSha384: finished.plainSha384,
            packSha384: finished.packSha384,
            frozen: finished.frozen,
            pay: payHash,
            payTx,
          };
          const anchored = await anchorVaultNote(note);
          return json({
            ok: true,
            fileId: finished.fileId,
            frozen: finished.frozen,
            bytes: finished.bytes,
            packSha384: finished.packSha384,
            topic: anchored.ok ? anchored.topic : TOPIC_ID,
            sequence: anchored.ok ? anchored.sequence : "",
            tx: anchored.ok ? anchored.tx : "",
            anchorDetail: anchored.ok ? "" : anchored.detail,
          });
        }
        if (op === "predicate") {
          const ipCap = await rateLimit("vault-predicate", ip, 5, HOUR);
          if (!ipCap.ok) return limited(ipCap);
          const label = String(body.label ?? "").slice(0, 80);
          const packSha = String(body.packSha384 ?? "");
          const plainSha = String(body.plainSha384 ?? "");
          const signerPk = String(body.signerPk ?? "");
          const signature = String(body.signature ?? "");
          const slhPk = String(body.slhPk ?? "");
          const slhSignature = String(body.slhSignature ?? "");
          const accountSig = String(body.accountSignature ?? "");
          const payer = String(body.payer ?? "");
          let canonical = "";
          try {
            canonical = predicateCanonical({ packSha384: packSha, plainSha384: plainSha, label });
          } catch (err) {
            return json({ ok: false, detail: err instanceof Error ? err.message : "Bad statement." }, 400);
          }
          if (!verifyPredicate(canonical, signerPk, signature, slhPk, slhSignature)) {
            return json({ ok: false, detail: "The lattice signatures do not match this statement. Nothing was written." }, 400);
          }
          const recovered = recoverPersonalSign(canonical, accountSig);
          if (!recovered) return json({ ok: false, detail: "The wallet did not sign this statement." }, 400);
          const account = (await mirrorJson(`/accounts/${payer}`)) as { evm_address?: string; __error?: number } | null;
          if (account?.__error) return json({ ok: false, retry: true, detail: "The mirror did not answer. Nothing was written." }, 503);
          if (!account?.evm_address || account.evm_address.toLowerCase() !== recovered.toLowerCase()) {
            return json({ ok: false, detail: "The wallet that signed is not this account." }, 400);
          }
          const acctCap = await rateLimit("vault-predicate-acct", payer, 3, DAY);
          if (!acctCap.ok) return limited(acctCap);
          const globalCap = await rateLimit("vault-predicate-all", "all", 40, DAY);
          if (!globalCap.ok) return limited(globalCap);
          const { vaultPredicateGate } = await import("@/lib/qvitrn/vault-guard.server");
          const durable = await vaultPredicateGate(TOPIC_ID, payer);
          if (!durable.ok) return json({ ok: false, retry: false, detail: durable.detail }, durable.status);
          const signedLabel = canonical.slice(canonical.lastIndexOf("\n") + 1);
          const { anchorVaultNote } = await import("@/lib/qvitrn/vault-ledger.mjs");
          const note = {
            v: "q-vitrn/vault-predicate@1",
            packSha384: packSha,
            plainSha384: plainSha,
            label: signedLabel,
            account: payer,
            signerPkSha384: sha384Hex(Buffer.from(signerPk, "hex")),
            sigSha384: sha384Hex(Buffer.from(signature, "hex")),
            slhSigSha384: sha384Hex(Buffer.from(slhSignature, "hex")),
          };
          const anchored = await anchorVaultNote(note);
          if (!anchored.ok) return json(anchored, 400);
          return json({
            ...anchored,
            not: "The topic holds hashes. It does not hold the key, the plaintext, the ciphertext, or a homomorphic evaluation.",
          });
        }
        if (op !== "put") return json({ ok: false, detail: "op must be begin, append, finish, put, or predicate." }, 400);
        const pack = body.pack as Record<string, unknown>;
        const payer = String(body.payer ?? "");
        const payHash = String(body.payHash ?? "");
        const paySignature = String(body.paySignature ?? "");
        const sha = packSha384(pack);
        const allowFallback = body.allowFallback === true;
        const windowSec = Math.min(72 * 3600, Math.max(0, Number(body.windowSec ?? 0) || 0));
        const notBefore = Math.min(4_000_000_000, Math.max(0, Number(body.notBefore ?? 0) || 0));
        const paid = await checkPayment(payer, payHash, sha, paySignature, allowFallback, windowSec, notBefore);
        if (!paid.ok) return json(paid, paid.retry ? 202 : 402);
        const payTx = paid.payTx;
        const putLimit = await rateLimit("vault-begin", ip, 20, HOUR);
        if (!putLimit.ok) return limited(putLimit);
        const { claimVaultBegin } = await import("@/lib/qvitrn/vault-guard.server");
        const { writeFrozenPackage, anchorVaultNote, ledgerAccepts } = await import("@/lib/qvitrn/vault-ledger.mjs");
        const { packBytes } = await import("@/lib/qvitrn/vault-core.mjs");
        let putBytes = 0;
        try {
          putBytes = packBytes(pack).length;
        } catch {
          return json({ ok: false, detail: "Package does not encode." }, 400);
        }
        const fits = ledgerAccepts(putBytes);
        if (!fits.ok) return json(fits, 413);
        const claim = await claimVaultBegin({ payTx, payHash, payAt: paid.at, packSha: sha, bytes: putBytes });
        if (!claim.ok) return json(claim, claim.status);
        if (claim.existing) return json({ ok: false, claimedFile: claim.existing, detail: `This payment already opened file ${claim.existing}. Do not pay again.` }, 409);
        const written = await writeFrozenPackage(pack, claim.memo);
        if (!written.ok) return json(written, 400);
        const note = {
          v: VAULT_VERSION,
          file: written.fileId,
          name: String(pack.name ?? "").slice(0, 80),
          plainBytes: pack.plainBytes,
          plainSha384: pack.plainSha384,
          packSha384: written.packSha384,
          frozen: written.frozen,
          pay: payHash,
          payTx,
        };
        const anchored = await anchorVaultNote(note);
        return json({ ...written, topic: anchored.ok ? anchored.topic : TOPIC_ID, sequence: anchored.ok ? anchored.sequence : "", tx: anchored.ok ? anchored.tx : "", anchorDetail: anchored.ok ? "" : anchored.detail });
      },
    },
  },
});
