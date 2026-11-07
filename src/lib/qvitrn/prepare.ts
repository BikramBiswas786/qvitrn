import { commitmentOf, encodeAnchor, rosterDocument, sigsDocument } from "./anchor";
import { canonicalIntentBytes, parseIntent } from "./intent";
import { quoteRoyalty, type Royalty } from "./royalty";
import { verifyMlDsa65 } from "./mldsa";
import { sha384Hex } from "./hash";
import { fromHex } from "./bytes";
import { runCircuit } from "./circuit";
import { canonicalJobBytes, MAX_JOB_GROSS, parseJob } from "./job";
import { ML_DSA_65 } from "./constants";

export type Prepared = {
  payeeAccountId: string;
  royalty: Royalty;
  anchorJson: string;
  anchorBytes: number;
  intentHash: string;
  fingerprint: string;
  pkCommitment: string;
  message: Uint8Array;
  publicKey: Uint8Array;
  signature: Uint8Array;
};

function rejectSecret(publicKeyHex: string): string | null {
  const hex = publicKeyHex.replace(/^0x/, "");
  if (hex.length === ML_DSA_65.secretKeyBytes * 2) {
    return "The server does not accept a secret key. Send the public key and the signature.";
  }
  return null;
}

export function prepareSigned(input: {
  intent: unknown;
  publicKeyHex: string;
  signatureHex: string;
}): { ok: true; prepared: Prepared } | { ok: false; detail: string } {
  const parsed = parseIntent(input.intent);
  if (!parsed.ok) return parsed;
  const secret = rejectSecret(input.publicKeyHex);
  if (secret) return { ok: false, detail: secret };
  const royalty = quoteRoyalty(parsed.intent.computeUnits, parsed.intent.rateMicroUsd);
  if (!royalty.ok) return royalty;
  const fresh = runCircuit(parsed.intent.circuit);
  if (fresh.outcome !== parsed.intent.outcome) {
    return { ok: false, detail: "Circuit outcome does not match a fresh run." };
  }
  let publicKey: Uint8Array;
  let signature: Uint8Array;
  try {
    publicKey = fromHex(input.publicKeyHex);
    signature = fromHex(input.signatureHex);
  } catch {
    return { ok: false, detail: "Public key or signature is not hex." };
  }
  const message = canonicalIntentBytes(parsed.intent);
  if (!verifyMlDsa65(signature, message, publicKey)) {
    return { ok: false, detail: "ML-DSA-65 verification failed." };
  }
  const anchor = encodeAnchor({
    intentHash: sha384Hex(message),
    sigCommitment: commitmentOf(sigsDocument(publicKey, signature)),
    pkCommitment: commitmentOf(rosterDocument(publicKey)),
    gross: royalty.grossMicroUsd,
    fee: royalty.feeMicroUsd,
    net: royalty.netMicroUsd,
    payee: parsed.intent.payeeAccountId,
    tool: parsed.intent.tool,
    circuit: parsed.intent.circuit,
  });
  if (!anchor.ok) return anchor;
  return {
    ok: true,
    prepared: {
      payeeAccountId: parsed.intent.payeeAccountId,
      royalty: {
        grossMicroUsd: royalty.grossMicroUsd,
        feeMicroUsd: royalty.feeMicroUsd,
        netMicroUsd: royalty.netMicroUsd,
      },
      anchorJson: anchor.json,
      anchorBytes: anchor.bytes,
      intentHash: sha384Hex(message),
      fingerprint: sha384Hex(publicKey),
      pkCommitment: commitmentOf(rosterDocument(publicKey)),
      message,
      publicKey,
      signature,
    },
  };
}

export function prepareJob(input: {
  job: unknown;
  publicKeyHex: string;
  signatureHex: string;
}): { ok: true; prepared: Prepared } | { ok: false; detail: string } {
  const parsed = parseJob(input.job);
  if (!parsed.ok) return parsed;
  const secret = rejectSecret(input.publicKeyHex);
  if (secret) return { ok: false, detail: secret };
  const royalty = quoteRoyalty(parsed.job.computeUnits, parsed.job.rateMicroUsd);
  if (!royalty.ok) return royalty;
  if (royalty.grossMicroUsd > MAX_JOB_GROSS) {
    return { ok: false, detail: `Job gross is above the testnet cap of ${MAX_JOB_GROSS} micro-USD.` };
  }
  let publicKey: Uint8Array;
  let signature: Uint8Array;
  try {
    publicKey = fromHex(input.publicKeyHex);
    signature = fromHex(input.signatureHex);
  } catch {
    return { ok: false, detail: "Public key or signature is not hex." };
  }
  const message = canonicalJobBytes(parsed.job);
  if (!verifyMlDsa65(signature, message, publicKey)) {
    return { ok: false, detail: "ML-DSA-65 verification failed." };
  }
  const anchor = encodeAnchor({
    intentHash: sha384Hex(message),
    sigCommitment: commitmentOf(sigsDocument(publicKey, signature)),
    pkCommitment: commitmentOf(rosterDocument(publicKey)),
    gross: royalty.grossMicroUsd,
    fee: royalty.feeMicroUsd,
    net: royalty.netMicroUsd,
    payee: parsed.job.payeeAccountId,
    tool: parsed.job.tool,
    circuit: "job",
    payload: parsed.job.payloadSha384,
  });
  if (!anchor.ok) return anchor;
  return {
    ok: true,
    prepared: {
      payeeAccountId: parsed.job.payeeAccountId,
      royalty: {
        grossMicroUsd: royalty.grossMicroUsd,
        feeMicroUsd: royalty.feeMicroUsd,
        netMicroUsd: royalty.netMicroUsd,
      },
      anchorJson: anchor.json,
      anchorBytes: anchor.bytes,
      intentHash: sha384Hex(message),
      fingerprint: sha384Hex(publicKey),
      pkCommitment: commitmentOf(rosterDocument(publicKey)),
      message,
      publicKey,
      signature,
    },
  };
}
