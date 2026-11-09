import { ML_DSA_65 } from "./constants";
import { sha384Hex, sha384Text } from "./hash";
import { utf8 } from "./bytes";
import { packMaterial, unpackMaterial } from "./material";
import { verifyMlDsa65 } from "./mldsa";
import { recoverPersonalSign } from "./payer";

/** What this route is, and what it is not. Kept next to the bytes a funder can check. */
export const SEGWIT_HONESTY =
  "The 3,309-byte ML-DSA-65 signature does not fit in one consensus message. It is submitted as Hedera topic chunks, which the public mirror returns. A file copy, when one exists, is invisible on that mirror. GET /api/segwit?file=0.0.123 pays a small FileContentsQuery and returns the bytes, only for files this topic already names, and it is rate limited. A write needs a one-time desk nonce, both signatures, a message of 512 characters or less, and stays under a per-IP and a daily cap. A short note under 600 bytes names the first chunk and the SHA-384. The account's secp256k1 personal_sign and the lattice signature are both checked first. This is not a ZK-STARK, not Celestia, and not a smart-contract account. Hedera accounts, schedules, and token transfers stay on classical keys. SLH-DSA on /api/hybrid-stamp is the hash-based seal. ML-KEM-768 on /api/kem-payload wraps a payload. It does not replace the host TLS.";

export const SEGWIT_NOTE_MAX = 600;

/** Limits that keep one write small. A witness is the message, a 1,952-byte key and a 3,309-byte signature. */
export const SEGWIT_LIMITS = {
  messageMaxChars: 512,
  maxChunks: 6,
  writesPerIpPerHour: 6,
  // Per account, so one busy user never blocks another. The global count is only a cost backstop
  // (each witness is about six 1 KB topic messages).
  writesPerAccountPerDay: 6,
  writesPerDayGlobal: 200,
  fileReadsPerIpPerHour: 10,
  paidFileReadsPerHourGlobal: 60,
  fileMaxBytes: 65536,
  fileQueryMaxHbar: 0.1,
  nonceTtlMinutes: 10,
} as const;

/** The account signs this line. The desk nonce makes each signature good for one write. */
export function segwitAuthMessage(accountId: string, messageSha384: string, nonce = ""): string {
  return nonce
    ? `q-vitrn/segwit@1\n${accountId}\n${messageSha384}\n${nonce}`
    : `q-vitrn/segwit@1\n${accountId}\n${messageSha384}`;
}

export function witnessBytes(message: string, publicKey: Uint8Array, signature: Uint8Array): Uint8Array {
  return packMaterial(utf8(message), publicKey, signature);
}

export function compactSegwitNote(input: {
  chunkSequence: string;
  chunkTotal: number;
  witnessSha384: string;
  accountId: string;
  ecdsaSigHex: string;
}): string {
  const note = JSON.stringify({
    v: "q-vitrn/segwit@1",
    chunk: input.chunkSequence,
    chunks: input.chunkTotal,
    witness: input.witnessSha384,
    sigBytes: ML_DSA_65.signatureBytes,
    account: input.accountId,
    ecdsa: input.ecdsaSigHex.replace(/^0x/, "").toLowerCase(),
    zk: false,
    da: "hcs-chunks",
  });
  const size = new TextEncoder().encode(note).length;
  if (size > SEGWIT_NOTE_MAX) {
    throw new Error(`SegWit note is ${size} bytes. The cap is ${SEGWIT_NOTE_MAX}.`);
  }
  return note;
}

export type SegwitCheck =
  | {
      ok: true;
      message: string;
      witnessSha384: string;
      accountId: string;
      evmAddress: string;
    }
  | { ok: false; detail: string };

/** Check both signatures. The lattice key signs the message. The account key signs the personal_sign string. */
export function checkSegwit(input: {
  message: string;
  accountId: string;
  expectedEvm: string;
  publicKey: Uint8Array;
  signature: Uint8Array;
  ecdsaSigHex: string;
  nonce?: string;
}): SegwitCheck {
  if (!/^0\.0\.[1-9][0-9]{0,9}$/.test(input.accountId)) {
    return { ok: false, detail: "Account id looks like 0.0.123." };
  }
  if (input.message.length < 1 || input.message.length > SEGWIT_LIMITS.messageMaxChars) {
    return { ok: false, detail: `Message must be 1 to ${SEGWIT_LIMITS.messageMaxChars} characters.` };
  }
  if (input.publicKey.length !== ML_DSA_65.publicKeyBytes || input.signature.length !== ML_DSA_65.signatureBytes) {
    return {
      ok: false,
      detail: `ML-DSA-65 must be a ${ML_DSA_65.publicKeyBytes}-byte key and a ${ML_DSA_65.signatureBytes}-byte signature.`,
    };
  }
  const messageBytes = utf8(input.message);
  if (!verifyMlDsa65(input.signature, messageBytes, input.publicKey)) {
    return { ok: false, detail: "ML-DSA-65 signature did not verify." };
  }
  const messageSha = sha384Hex(messageBytes);
  const auth = segwitAuthMessage(input.accountId, messageSha, input.nonce ?? "");
  const recovered = recoverPersonalSign(auth, input.ecdsaSigHex);
  if (!recovered) return { ok: false, detail: "ECDSA personal_sign did not recover." };
  if (recovered.toLowerCase() !== input.expectedEvm.toLowerCase()) {
    return {
      ok: false,
      detail: `Recovered ${recovered} does not match the mirror address ${input.expectedEvm}.`,
    };
  }
  const packed = witnessBytes(input.message, input.publicKey, input.signature);
  return {
    ok: true,
    message: input.message,
    witnessSha384: sha384Hex(packed),
    accountId: input.accountId,
    evmAddress: recovered,
  };
}

export function checkWitnessFile(bytes: Uint8Array, expectedSha: string):
  | { ok: true; message: string }
  | { ok: false; detail: string } {
  if (sha384Hex(bytes) !== expectedSha) return { ok: false, detail: "File bytes do not match the topic hash." };
  const unpacked = unpackMaterial(bytes);
  if (!unpacked) return { ok: false, detail: "File is not a q-vitrn material pack." };
  if (!verifyMlDsa65(unpacked.signature, unpacked.message, unpacked.publicKey)) {
    return { ok: false, detail: "Lattice signature inside the file failed." };
  }
  return { ok: true, message: new TextDecoder().decode(unpacked.message) };
}

export function messageSha384(message: string): string {
  return sha384Text(message);
}
