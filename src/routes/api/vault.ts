import { createFileRoute } from "@tanstack/react-router";
import { OPERATOR_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { recoverPersonalSign } from "@/lib/qvitrn/payer";
import { HEDERA_FILE_MAX, VAULT_CHUNK_BYTES, VAULT_DESK_COPY_MAX, VAULT_HTTP_BODY_MAX, VAULT_MAX_PLAIN, VAULT_VERSION, b64ToBytes, packSha384, predicateCanonical, sha384Hex, verifyPredicate, vaultStoreMessage } from "@/lib/qvitrn/vault-core.mjs";
import { findVaultPayment, scanVaultNotes } from "@/lib/qvitrn/vault-pay.mjs";

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

async function mirrorJson(path: string): Promise<Record<string, unknown> | null> {
  const res = await fetch(`${MIRROR}${path}`, { signal: AbortSignal.timeout(12_000) }).catch(() => null);
  if (!res) return { __error: 0 };
  if (res.status === 404) return null;
  if (!res.ok) return { __error: res.status };
  return (await res.json()) as Record<string, unknown>;
}

const noteCache = new Map();

async function paymentUsed(ids: string[]): Promise<string | null> {
  const file = await scanVaultNotes(mirrorJson, TOPIC_ID, ids, { cache: noteCache, pageLimit: 80 });
  return file ? String(file) : null;
}

async function checkPayment(payer: string, payHash: string, packSha: string, paySignature: string, allowFallback: boolean, windowSec: number, notBefore: number) {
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
    isUsed: paymentUsed,
  });
  return found;
}

export const Route = createFileRoute("/api/vault")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const file = url.searchParams.get("file") ?? "";
        if (url.searchParams.has("copy")) {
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
        const { readPackageFile } = await import("@/lib/qvitrn/vault-ledger.mjs");
        const read = await readPackageFile(file);
        if (!read.ok) return json(read, 400);
        return json({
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
        });
      },
      POST: async ({ request }) => {
        if (Number(request.headers.get("content-length") ?? 0) > VAULT_HTTP_BODY_MAX) return json({ ok: false, detail: "Body too large." }, 413);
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
          if (!paid.ok) return json(paid, "retry" in paid && paid.retry ? 202 : 402);
          const payTx = "payTx" in paid ? String(paid.payTx ?? "") : "";
          if (op === "begin") {
            const { claimVaultBegin, vaultBeginMemo } = await import("@/lib/qvitrn/vault-guard.server");
            const claim = await claimVaultBegin(payHash, Number(body.bytes ?? VAULT_DESK_COPY_MAX));
            if (!claim.ok) return json(claim, claim.retry ? 202 : 429);
            if (claim.existing) {
              const { vaultFileSize } = await import("@/lib/qvitrn/vault-ledger.mjs");
              const resumed = await vaultFileSize(claim.existing, sha);
              return json({ ...resumed, resumed: true }, resumed.ok ? 200 : 409);
            }
            const { beginVaultFile } = await import("@/lib/qvitrn/vault-ledger.mjs");
            const started = await beginVaultFile(sha, vaultBeginMemo(payHash));
            return json(started, started.ok ? 200 : 400);
          }
          const fileId = String(body.fileId ?? "");
          if (op === "append") {
            let chunk: Uint8Array;
            try {
              chunk = b64ToBytes(String(body.chunkB64 ?? ""));
            } catch (err) {
              return json({ ok: false, detail: err instanceof Error ? err.message : "Bad chunk." }, 400);
            }
            if (chunk.length > VAULT_CHUNK_BYTES) return json({ ok: false, detail: `Chunk is over ${VAULT_CHUNK_BYTES} bytes.` }, 413);
            const { appendVaultChunk } = await import("@/lib/qvitrn/vault-ledger.mjs");
            const appended = await appendVaultChunk(fileId, sha, Number(body.offset), chunk);
            return json(appended, appended.ok ? 200 : 400);
          }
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
        if (!paid.ok) return json(paid, "retry" in paid && paid.retry ? 202 : 402);
        const payTx = "payTx" in paid ? String(paid.payTx ?? "") : "";
        const { claimVaultBegin, vaultBeginMemo } = await import("@/lib/qvitrn/vault-guard.server");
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
        const claim = await claimVaultBegin(payHash, putBytes);
        if (!claim.ok) return json(claim, claim.retry ? 202 : 429);
        if (claim.existing) return json({ ok: false, file: claim.existing, detail: `This payment already opened file ${claim.existing}. Do not pay again.` }, 409);
        const written = await writeFrozenPackage(pack, vaultBeginMemo(payHash));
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
        return json({ ok: true, ...written, topic: anchored.ok ? anchored.topic : TOPIC_ID, sequence: anchored.ok ? anchored.sequence : "", tx: anchored.ok ? anchored.tx : "", anchorDetail: anchored.ok ? "" : anchored.detail });
      },
    },
  },
});
