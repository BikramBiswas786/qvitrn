import { ALGORITHM, ANCHOR_SCHEMA, HCS_MAX_BYTES, ROSTER_SCHEMA, SHA384_HEX, SIGS_SCHEMA } from "./constants";
import { utf8 } from "./bytes";
import { sha384Hex, sha384Text } from "./hash";

export type AnchorFields = {
  intentHash: string;
  sigCommitment: string;
  pkCommitment: string;
  gross: number;
  fee: number;
  net: number;
  payee: string;
  tool: string;
  circuit: string;
  payload?: string;
};

export function rosterDocument(publicKey: Uint8Array): string {
  return `${ROSTER_SCHEMA}\n${sha384Hex(publicKey)}`;
}

export function sigsDocument(publicKey: Uint8Array, signature: Uint8Array): string {
  return `${SIGS_SCHEMA}\n${sha384Hex(publicKey)} ${sha384Hex(signature)}`;
}

export function encodeAnchor(fields: AnchorFields): { ok: true; json: string; bytes: number } | { ok: false; detail: string } {
  for (const value of [fields.intentHash, fields.sigCommitment, fields.pkCommitment]) {
    if (!/^[0-9a-f]{96}$/.test(value) || value.length !== SHA384_HEX) {
      return { ok: false, detail: "Anchor digest must be lowercase SHA-384 hex." };
    }
  }
  if (fields.fee + fields.net !== fields.gross) {
    return { ok: false, detail: "fee + net must equal gross." };
  }
  if (!/^(bell|deutsch|ghz|maxcut|job)$/.test(fields.circuit)) {
    return { ok: false, detail: "Anchor circuit id is not recognized." };
  }
  if (fields.circuit === "job" && (!fields.payload || !/^[0-9a-f]{96}$/.test(fields.payload))) {
    return { ok: false, detail: "A job anchor needs a payload SHA-384." };
  }
  const json = JSON.stringify({
    v: ANCHOR_SCHEMA,
    alg: ALGORITHM,
    intent: fields.intentHash,
    sig: fields.sigCommitment,
    pk: fields.pkCommitment,
    k: 1,
    n: 1,
    gross: fields.gross,
    fee: fields.fee,
    net: fields.net,
    payee: fields.payee,
    tool: fields.tool,
    circ: fields.circuit,
    ...(fields.circuit === "job" ? { payload: fields.payload } : {}),
  });
  const bytes = utf8(json).length;
  if (bytes > HCS_MAX_BYTES) {
    return { ok: false, detail: `Anchor is ${bytes} bytes. HCS allows ${HCS_MAX_BYTES}.` };
  }
  return { ok: true, json, bytes };
}

export function commitmentOf(document: string): string {
  return sha384Text(document);
}
