// @ts-nocheck
/**
 * qv-smtp@1
 * A local SMTP dialogue: EHLO, MAIL FROM, RCPT TO, DATA, QUIT.
 * The receiver must load a qv-alias-directory@1 file. A loose card list is refused.
 * Runs on this device only; no public mail server or name server.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";
import { canonical } from "./envelope.mjs";
import { b64, createSigner, pinnedDual, unb64 } from "../trust/trust.mjs";
import { verifyCard } from "./aliascard.mjs";

export const DIRECTORY_PURPOSE = "alias-directory";
const te = new TextEncoder();

function directoryBytes(cards) {
  return te.encode(`qv-alias-directory@2|${bytesToHex(sha384(te.encode(canonical({ type: "qv-alias-directory@1", cards }))))}`);
}

/** The directory host signs the card list with keys pinned in the reader's trust root. */
export function signDirectory(cards, signer = createSigner(DIRECTORY_PURPOSE)) {
  const bytes = directoryBytes(cards);
  return {
    directory: {
      type: "qv-alias-directory@1",
      cards,
      signatures: {
        mlDsa87: { algorithm: "ML-DSA-87", publicKey: b64(signer.dsa.publicKey), value: b64(ml_dsa87.sign(bytes, signer.dsa.secretKey)) },
        slhDsa: { algorithm: "SLH-DSA-SHA2-256f", publicKey: b64(signer.slh.publicKey), value: b64(slh_dsa_sha2_256f.sign(bytes, signer.slh.secretKey)) },
      },
    },
    trust: signer.trust,
  };
}

export function verifyDirectory(directory, trust) {
  if (directory?.type !== "qv-alias-directory@1" || !Array.isArray(directory.cards)) return fail("directory file required");
  const sig = directory.signatures;
  if (!sig?.mlDsa87 || !sig?.slhDsa) return fail("directory is not signed");
  if (!pinnedDual(trust, DIRECTORY_PURPOSE, sig)) return fail("directory keys are not pinned in your trust root");
  try {
    const bytes = directoryBytes(directory.cards);
    if (!ml_dsa87.verify(unb64(sig.mlDsa87.value), bytes, unb64(sig.mlDsa87.publicKey))) return fail("directory signature refused");
    if (!slh_dsa_sha2_256f.verify(unb64(sig.slhDsa.value), bytes, unb64(sig.slhDsa.publicKey))) return fail("directory signature refused");
  } catch {
    return fail("directory signature refused");
  }
  return { ok: true };
}

function fail(detail) {
  return { ok: false, detail };
}

export function deliverSmtp(lines, directory, trust) {
  if (!Array.isArray(lines) || directory?.type !== "qv-alias-directory@1" || !Array.isArray(directory.cards)) return fail("directory file required");
  const signedDirectory = verifyDirectory(directory, trust);
  if (!signedDirectory.ok) return signedDirectory;
  const cards = directory.cards;
  let state = "need-ehlo";
  let from = "";
  let to = "";
  const data = [];
  for (const line of lines) {
    if (typeof line !== "string") return fail("smtp refused");
    if (state === "data") {
      if (line === ".") {
        state = "need-quit";
        continue;
      }
      data.push(line);
      continue;
    }
    const upper = line.toUpperCase();
    if (state === "need-ehlo" && upper.startsWith("EHLO ")) {
      state = "need-mail";
      continue;
    }
    if (state === "need-mail" && upper.startsWith("MAIL FROM:")) {
      from = line.slice(10).trim();
      state = "need-rcpt";
      continue;
    }
    if (state === "need-rcpt" && upper.startsWith("RCPT TO:")) {
      to = line.slice(8).trim();
      state = "need-data";
      continue;
    }
    if (state === "need-data" && upper === "DATA") {
      state = "data";
      continue;
    }
    if (state === "need-quit" && upper === "QUIT") {
      state = "done";
      continue;
    }
    return fail("smtp refused");
  }
  if (state !== "done") return fail("smtp refused");
  const id = to.replace(/^</, "").replace(/>$/, "").split("@")[0];
  const card = cards.find((item) => item?.id === id && item.state !== "retired");
  if (!card || !verifyCard(card).ok) return fail("alias refused");
  if (!from.includes("@")) return fail("smtp refused");
  let letter;
  try {
    letter = JSON.parse(data.join(""));
  } catch {
    return fail("letter refused");
  }
  if (letter?.to !== card.id) return fail("letter refused");
  return { ok: true, letter, detail: "Mail handshake delivered the sealed letter on this device." };
}
