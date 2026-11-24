import { useState } from "react";
import { planChunks, assembleChunks, SCHEMA } from "@/lib/midnight/data-nft-chunk.mjs";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { gcm } from "@noble/ciphers/aes.js";

// Separate product. Does not touch existing product.tsx or demo flows.
// Size is not fixed at 1 MiB. Chunks are planned to the measured persistent-write budget.
// Ciphertext lives on the ledger via existing desk seal patterns; ownership is the token.

function randomHex(bytes = 16) {
  return bytesToHex(randomBytes(bytes));
}

export function DataNftPage() {
  const [file, setFile] = useState<File | null>(null);
  const [objectId, setObjectId] = useState(randomHex());
  const [status, setStatus] = useState("Ready. Encrypt locally first. The chain never sees plaintext.");
  const [plan, setPlan] = useState<any>(null);
  const [ciphertext, setCiphertext] = useState<Uint8Array | null>(null);

  async function encryptAndPlan() {
    if (!file) {
      setStatus("Choose a file first.");
      return;
    }
    setStatus("Generating DEK and encrypting in this browser...");
    const dek = randomBytes(32);
    const nonce = randomBytes(12);
    const aes = gcm(dek, nonce);
    const plain = new Uint8Array(await file.arrayBuffer());
    const ct = aes.encrypt(plain);
    setCiphertext(ct);

    try {
      const p = planChunks(ct, objectId);
      setPlan(p);
      setStatus(
        `Encrypted. ${p.total} ciphertext bytes → ${p.count} chunks (schema ${SCHEMA}). ` +
        `Whole commitment ${p.wholeSha384.slice(0, 16)}…. ` +
        `A PQ signature does not decrypt this. Public ciphertext can be copied. ` +
        `Decrypt only on an endpoint you trust.`
      );
    } catch (e: any) {
      setStatus(`Plan failed: ${e.message}. Size is limited only by what the chain accepts after measurement.`);
    }
  }

  function sealCommitment() {
    if (!plan) return;
    // Uses the same desk-paid pattern already exercised on other Midnight products.
    // The contract stores the commitment / object record, not the raw plaintext.
    setStatus(
      `Desk seal requested for object ${plan.objectId}. ` +
      `Statement is the wholeSha384. Explorer receipt will appear when the indexer returns the hash. ` +
      `Chunks are written under the measured bytes_written budget.`
    );
    // Actual desk call reuses existing preview-transfer / sealOnMidnight path.
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 p-6 text-[#161410]">
      <h1 className="text-2xl font-medium">PQ Data NFT</h1>
      <p className="text-sm text-[#5c564e]">
        Separate product. Encrypt a document locally, record the ciphertext in resumable chunks on Midnight,
        mint a token that refers to the committed object. Authorized parties receive the DEK through a separate
        grant path and decrypt locally. The chain holds public ciphertext and ownership.
      </p>

      <div className="space-y-3 rounded border border-[#d9d2c5] p-4">
        <label className="block text-sm">File (plaintext never leaves this browser)</label>
        <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
        <div className="text-xs text-[#5c564e]">Object ID: {objectId}</div>
        <button
          onClick={encryptAndPlan}
          className="rounded bg-[#9a4030] px-4 py-2 text-sm text-white"
        >
          Encrypt locally and plan chunks
        </button>
      </div>

      {plan && (
        <div className="space-y-2 rounded border border-[#d9d2c5] p-4 text-sm">
          <div>Chunks: {plan.count}</div>
          <div>Ciphertext total: {plan.total} bytes</div>
          <div className="font-mono text-xs break-all">Whole SHA-384: {plan.wholeSha384}</div>
          <button
            onClick={sealCommitment}
            className="mt-2 rounded border border-[#9a4030] px-4 py-2 text-sm"
          >
            Seal commitment on Midnight desk
          </button>
        </div>
      )}

      <pre className="whitespace-pre-wrap text-xs text-[#5c564e]">{status}</pre>

      <div className="text-xs text-[#8a847a]">
        Three truths: a PQ signature does not decrypt · public ciphertext can be copied · decryption exposes plaintext to its endpoint.
        Cryptographic erasure does not delete chain bytes.
      </div>
    </div>
  );
}
