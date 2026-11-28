import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { DeskFrame } from "@/components/hub/frame";
import { ReceiptCard } from "@/components/hub/receipt";
import { existedCanonical, inventoryCanonical } from "@/lib/hub/desk.mjs";
import { checkSeal } from "@/lib/qvitrn/fns";
import { fromHex, utf8 } from "@/lib/qvitrn/bytes";
import { sha384Hex, sha384Text } from "@/lib/qvitrn/hash";
import { canonicalJobBytes } from "@/lib/qvitrn/job";
import { verifyMlDsa65 } from "@/lib/qvitrn/mldsa";
import { HUB_SCHEMA, type HubReceipt } from "@/lib/hub/write";

export const Route = createFileRoute("/hub/evidence")({
  component: EvidenceDesk,
});

type OldReceipt = {
  schema?: string;
  file?: string;
  sha384?: string;
  claim?: string;
  at?: string;
  publicKey?: string;
  signature?: string;
  rows?: Array<{ kind: string; item: string; next: string }>;
  log?: { status?: string };
};

function messageFor(receipt: OldReceipt) {
  if (receipt.schema === "qv-existed@1" && receipt.file && receipt.sha384 && receipt.claim && receipt.at) {
    return existedCanonical({ fileName: receipt.file, sha384: receipt.sha384, claim: receipt.claim, at: receipt.at });
  }
  if (receipt.schema === "qv-pki-inventory@1" && Array.isArray(receipt.rows)) return inventoryCanonical(receipt.rows);
  return "";
}

function isHub(value: unknown): value is HubReceipt {
  if (!value || typeof value !== "object") return false;
  const row = value as HubReceipt;
  return row.schema === HUB_SCHEMA && Array.isArray(row.signers) && Array.isArray(row.logs) && typeof row.sha384 === "string";
}

function EvidenceDesk() {
  const lookup = useServerFn(checkSeal);
  const [receipt, setReceipt] = useState<HubReceipt | OldReceipt | null>(null);
  const [verdict, setVerdict] = useState("Drop the receipt, then the file.");
  const [lattice, setLattice] = useState("Not checked");
  const [hashLabel, setHashLabel] = useState("Not checked");
  const [logLabel, setLogLabel] = useState("Not checked");
  const [needFile, setNeedFile] = useState(false);

  function readReceipt(raw: string) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (isHub(parsed)) {
        const good = parsed.signers.every((signer) => {
          try {
            return verifyMlDsa65(fromHex(signer.signature), canonicalJobBytes(signer.job), fromHex(signer.publicKey));
          } catch {
            return false;
          }
        });
        const distinct = new Set(parsed.signers.map((item) => item.publicKey)).size;
        const enough = parsed.desk === "room" ? distinct >= 2 && parsed.signers.length >= 2 : parsed.signers.length >= 1;
        setReceipt(parsed);
        setLattice(good && enough ? "Matches" : "Refused");
        setHashLabel("Not checked");
        setLogLabel(parsed.logs.some((row) => row.sequence) ? "Waiting on the file" : "Not written");
        setNeedFile(true);
        setVerdict(good && enough ? "Signature matches. Drop the same file." : "No match. The signature is wrong, or this hash is not on the log.");
        return;
      }
      const old = parsed as OldReceipt;
      if (!old.publicKey || !old.signature) {
        setVerdict("This file has no public key or signature.");
        setReceipt(null);
        return;
      }
      const message = messageFor(old);
      if (!message) {
        setVerdict("This receipt is not a hub receipt, an existence proof, or a PKI inventory.");
        setReceipt(null);
        return;
      }
      const ok = verifyMlDsa65(fromHex(old.signature), utf8(message), fromHex(old.publicKey));
      setReceipt(old);
      setLattice(ok ? "Matches" : "Refused");
      setHashLabel(old.sha384 ? "Not checked" : "No file hash");
      setLogLabel("Not written");
      setNeedFile(Boolean(old.sha384));
      setVerdict(ok ? "Signature matches. The public log has no line on this older receipt." : "No match. The signature is wrong, or this hash is not on the log.");
    } catch {
      setVerdict("That text is not a receipt.");
      setReceipt(null);
    }
  }

  async function checkFile(list: FileList | null) {
    const file = list?.[0];
    if (!file || !receipt) {
      setVerdict("Drop the receipt, then the file.");
      return;
    }
    const sha384 = sha384Hex(new Uint8Array(await file.arrayBuffer()));
    if (isHub(receipt)) {
      const same = sha384 === receipt.sha384;
      setHashLabel(same ? "Matches" : "Different file");
      if (!same || lattice !== "Matches") {
        setLogLabel("Not checked");
        setVerdict("No match. The signature is wrong, or this hash is not on the log.");
        return;
      }
      const sequences = receipt.logs.map((row) => row.sequence).filter((item): item is string => Boolean(item));
      if (sequences.length < (receipt.desk === "room" ? 2 : 1)) {
        setLogLabel("Not written");
        setVerdict("No match. The signature is wrong, or this hash is not on the log.");
        return;
      }
      const hits = [];
      for (const sequence of sequences) {
        const found = await lookup({ data: { digest: sha384, sequence } });
        if (found.ok && found.hits.some((hit) => hit.sequence === Number(sequence))) hits.push(sequence);
      }
      if (hits.length === sequences.length) {
        setLogLabel(hits.map((item) => `Sequence ${item}`).join(", "));
        setVerdict("Signature matches and this hash is on the log.");
        return;
      }
      setLogLabel("Not shown yet");
      setVerdict(`The signature matches. The mirror has not shown sequence ${sequences.join(", ")} yet.`);
      return;
    }
    const old = receipt as OldReceipt;
    if (old.schema === "qv-pki-inventory@1" && Array.isArray(old.rows)) {
      const same = sha384Text(await file.text()) === sha384Text(inventoryCanonical(old.rows));
      setHashLabel(same ? "Matches" : "Different file");
      setLogLabel("Not written");
      setVerdict(same && lattice === "Matches" ? "Signature matches. The public log has no line on this older receipt." : "No match. The signature is wrong, or this hash is not on the log.");
      return;
    }
    const same = sha384 === old.sha384;
    setHashLabel(same ? "Matches" : "Different file");
    setLogLabel("Not written");
    setVerdict(same && lattice === "Matches" ? "Signature matches. The public log has no line on this older receipt." : "No match. The signature is wrong, or this hash is not on the log.");
  }

  return (
    <DeskFrame
      kicker="Evidence desk"
      title="Evidence desk"
      lede="Drop the receipt, then the file. One verdict: the signature matches and the hash is on the log, or it does not."
    >
      <textarea
        className="min-h-36 w-full rounded-md border border-line-dark bg-panel p-3 font-mono text-sm"
        placeholder="Paste the receipt JSON"
        aria-label="Receipt"
        onChange={(event) => readReceipt(event.target.value)}
      />
      {needFile ? <input className="block" type="file" aria-label="File to check" onChange={(event) => void checkFile(event.target.files)} /> : null}
      <ReceiptCard sentence={verdict} lattice={lattice} hashLabel={hashLabel} logLabel={logLabel} />
    </DeskFrame>
  );
}
