import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { DeskFrame } from "@/components/hub/frame";
import { existedCanonical, inventoryCanonical } from "@/lib/hub/desk.mjs";
import { utf8 } from "@/lib/qvitrn/bytes";
import { sha384Hex } from "@/lib/qvitrn/hash";
import { verifyMlDsa65 } from "@/lib/qvitrn/mldsa";

export const Route = createFileRoute("/hub/evidence")({
  component: EvidenceDesk,
});

type Receipt = {
  schema?: string;
  file?: string;
  sha384?: string;
  claim?: string;
  at?: string;
  publicKey?: string;
  signature?: string;
  rows?: Array<{ kind: string; item: string; next: string }>;
};

function hexToBytes(hex: string) {
  const clean = hex.replace(/^0x/, "");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function messageFor(receipt: Receipt) {
  if (receipt.schema === "qv-existed@1" && receipt.file && receipt.sha384 && receipt.claim && receipt.at) {
    return existedCanonical({ fileName: receipt.file, sha384: receipt.sha384, claim: receipt.claim, at: receipt.at });
  }
  if (receipt.schema === "qv-pki-inventory@1" && Array.isArray(receipt.rows)) return inventoryCanonical(receipt.rows);
  return "";
}

function EvidenceDesk() {
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [verdict, setVerdict] = useState("Paste a receipt from Inventor, journalist, lawyer or from Bank, defense, hospital.");
  const [fileNote, setFileNote] = useState("");

  function readReceipt(raw: string) {
    try {
      const parsed = JSON.parse(raw) as Receipt;
      if (!parsed.publicKey || !parsed.signature) {
        setVerdict("This file has no public key or signature.");
        setReceipt(null);
        return;
      }
      const message = messageFor(parsed);
      if (!message) {
        setVerdict("This receipt is not an existence proof or a PKI inventory.");
        setReceipt(null);
        return;
      }
      const ok = verifyMlDsa65(hexToBytes(parsed.signature), utf8(message), hexToBytes(parsed.publicKey));
      setReceipt(parsed);
      setVerdict(ok ? "Signature matches. The statement was not altered." : "Signature refused. The statement does not match the key.");
      setFileNote("");
    } catch {
      setVerdict("That text is not a receipt.");
      setReceipt(null);
    }
  }

  async function checkFile(list: FileList | null) {
    const file = list?.[0];
    if (!file || !receipt?.sha384) {
      setFileNote("Load an existence receipt first.");
      return;
    }
    const sha384 = sha384Hex(new Uint8Array(await file.arrayBuffer()));
    setFileNote(sha384 === receipt.sha384 ? "Same file. The hash matches the receipt." : "Different file. The hash does not match.");
  }

  return (
    <DeskFrame
      kicker="Evidence desk"
      title="Evidence desk"
      lede="Check a receipt. The signature is ML-DSA-65. If the receipt names a file, drop that file here to see whether the hash still matches. The file is not stored."
    >
      <textarea
        className="min-h-36 w-full rounded-md border border-line-dark bg-panel p-3 font-mono text-sm"
        placeholder="Paste the receipt JSON"
        aria-label="Receipt"
        onChange={(event) => readReceipt(event.target.value)}
      />
      <p className="font-mono text-sm">{verdict}</p>
      {receipt?.schema === "qv-existed@1" ? (
        <div className="border border-line-dark p-3 text-sm">
          <p>{receipt.file}</p>
          <p className="mt-1 text-mist">{receipt.claim}</p>
          <p className="mt-1 font-mono text-xs text-mist">{receipt.at}</p>
          <input className="mt-3 block" type="file" aria-label="File to check" onChange={(event) => void checkFile(event.target.files)} />
          {fileNote ? <p className="mt-2">{fileNote}</p> : null}
        </div>
      ) : null}
      {receipt?.schema === "qv-pki-inventory@1" && receipt.rows ? (
        <ul className="font-mono text-xs">
          {receipt.rows.map((row) => (
            <li key={row.item}>
              {row.kind} · {row.item}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-sm text-mist">
        The readiness matrix stays on <Link to="/evidence" className="underline">Evidence</Link>. This desk only checks receipts.
      </p>
    </DeskFrame>
  );
}
