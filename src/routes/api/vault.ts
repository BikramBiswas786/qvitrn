import { createFileRoute } from "@tanstack/react-router";
import { OPERATOR_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { recoverPersonalSign } from "@/lib/qvitrn/payer";
import { HEDERA_FILE_MAX, VAULT_CHUNK_BYTES, VAULT_MAX_PLAIN, VAULT_STORE_TINYBARS, VAULT_VERSION, b64ToBytes, packSha384, vaultStoreMessage } from "@/lib/qvitrn/vault-core.mjs";

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

function mirrorTxId(payHash: string): string | null {
  const match = /^0\.0\.[1-9]\d*@(\d+)\.(\d+)$/.exec(payHash);
  if (!match) return null;
  const [account] = payHash.split("@");
  return `${account}-${match[1]}-${match[2].padStart(9, "0")}`;
}
const OPERATOR_EVM = "0x620b69e63699edf397146d1306e38fc9f289f981";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

async function mirrorJson(path: string): Promise<Record<string, unknown> | null> {
  const res = await fetch(`${MIRROR}${path}`, { signal: AbortSignal.timeout(12_000) }).catch(() => null);
  if (!res?.ok) return null;
  return (await res.json()) as Record<string, unknown>;
}

async function paymentUsed(payHash: string): Promise<string | null> {
  const recent = (await mirrorJson(`/topics/${TOPIC_ID}/messages?limit=100&order=desc`)) as { messages?: { message: string }[] } | null;
  for (const row of recent?.messages ?? []) {
    try {
      const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as { v?: string; pay?: string; file?: string };
      if (typeof note.v === "string" && note.v.startsWith("q-vitrn/vault@") && note.pay === payHash && note.file) return note.file;
    } catch {
      // not a vault note
    }
  }
  return null;
}

async function checkPayment(payer: string, payHash: string, packSha: string, paySignature: string) {
  if (!/^0\.0\.[1-9]\d*$/.test(payer)) return { ok: false as const, detail: "Payer account id is missing." };
  const hashOk = /^0x[0-9a-fA-F]{64}$/.test(payHash);
  const idOk = /^0\.0\.[1-9]\d*@\d+\.\d+$/.test(payHash);
  if (!hashOk && !idOk) return { ok: false as const, detail: "Send the wallet transaction hash, or a HashScan transaction id." };
  const recovered = recoverPersonalSign(vaultStoreMessage(packSha), paySignature);
  if (!recovered) return { ok: false as const, detail: "The store signature did not recover. Sign the package hash in the wallet." };
  const account = (await mirrorJson(`/accounts/${payer}`)) as { evm_address?: string } | null;
  if (!account?.evm_address || account.evm_address.toLowerCase() !== recovered.toLowerCase()) {
    return { ok: false as const, detail: "The wallet that signed is not this account." };
  }
  if (hashOk) {
    const row = (await mirrorJson(`/contracts/results/${payHash}`)) as { from?: string; to?: string; amount?: number; error_message?: string } | null;
    if (!row) return { ok: false as const, detail: "That hash is not on the mirror yet. Wait half a minute, or paste the HashScan transaction id." };
    if (row.error_message) return { ok: false as const, detail: "The HBAR transfer failed." };
    if (String(row.to ?? "").toLowerCase() !== OPERATOR_EVM.toLowerCase()) return { ok: false as const, detail: "That hash was not paid to the operator." };
    if (String(row.from ?? "").toLowerCase() !== recovered.toLowerCase()) return { ok: false as const, detail: "The HBAR came from a different address than the signature." };
    if (Number(row.amount ?? 0) < VAULT_STORE_TINYBARS) return { ok: false as const, detail: "The transfer is under 1 HBAR." };
  } else {
    const mirrorId = mirrorTxId(payHash);
    if (!mirrorId) return { ok: false as const, detail: "That transaction id is not a Hedera id." };
    const body = (await mirrorJson(`/transactions/${mirrorId}`)) as {
      transactions?: { result?: string; name?: string; transfers?: { account: string; amount: number }[] }[];
    } | null;
    const txs = body?.transactions ?? [];
    const tx = txs.find((row) => row.result === "SUCCESS" && row.name === "CRYPTOTRANSFER");
    if (!tx) return { ok: false as const, detail: "That transaction is not a successful HBAR transfer." };
    const sent = (tx.transfers ?? []).some((row) => row.account === payer && row.amount <= -VAULT_STORE_TINYBARS);
    const got = (tx.transfers ?? []).some((row) => row.account === OPERATOR_ID && row.amount >= VAULT_STORE_TINYBARS);
    if (!sent || !got) return { ok: false as const, detail: `Need at least 1 HBAR from ${payer} to ${OPERATOR_ID}.` };
  }
  const used = await paymentUsed(payHash);
  if (used) return { ok: false as const, detail: `That payment already stored file ${used}.`, file: used };
  return { ok: true as const };
}

export const Route = createFileRoute("/api/vault")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const file = url.searchParams.get("file") ?? "";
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
            storeHbar: 1,
            operator: OPERATOR_ID,
            topic: TOPIC_ID,
            not: ["file storage of the plaintext", "homomorphic use of the sealed file", "a ZK decryption", "a replacement for the Hedera account key"],
          });
        }
        const { readPackageFile } = await import("@/lib/qvitrn/vault-ledger.mjs");
        const read = await readPackageFile(file);
        if (!read.ok) return json(read, 400);
        return json({ ok: true, file, pack: read.pack, bytes: read.bytes, packSha384: read.packSha384, source: read.source, mirrorRest: false });
      },
      POST: async ({ request }) => {
        if (Number(request.headers.get("content-length") ?? 0) > 200_000) return json({ ok: false, detail: "Body too large." }, 413);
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
          const paid = await checkPayment(payer, payHash, sha, paySignature);
          if (!paid.ok) return json(paid, 402);
          if (op === "begin") {
            const { beginVaultFile } = await import("@/lib/qvitrn/vault-ledger.mjs");
            const started = await beginVaultFile(sha);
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
        if (op !== "put") return json({ ok: false, detail: "op must be begin, append, finish, or put." }, 400);
        const pack = body.pack as Record<string, unknown>;
        const payer = String(body.payer ?? "");
        const payHash = String(body.payHash ?? "");
        const paySignature = String(body.paySignature ?? "");
        const sha = packSha384(pack);
        const paid = await checkPayment(payer, payHash, sha, paySignature);
        if (!paid.ok) return json(paid, 402);
        const { writeFrozenPackage, anchorVaultNote } = await import("@/lib/qvitrn/vault-ledger.mjs");
        const written = await writeFrozenPackage(pack);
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
        };
        const anchored = await anchorVaultNote(note);
        return json({ ok: true, ...written, topic: anchored.ok ? anchored.topic : TOPIC_ID, sequence: anchored.ok ? anchored.sequence : "", tx: anchored.ok ? anchored.tx : "", anchorDetail: anchored.ok ? "" : anchored.detail });
      },
    },
  },
});
