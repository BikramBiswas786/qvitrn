import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { DeskFrame, downloadText } from "@/components/hub/frame";
import { existedCanonical } from "@/lib/hub/desk.mjs";
import { toHex, utf8 } from "@/lib/qvitrn/bytes";
import { sha384Hex } from "@/lib/qvitrn/hash";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "@/lib/qvitrn/mldsa";

export const Route = createFileRoute("/hub/counsel")({
  component: CounselDesk,
});

const STORE = "qv-existed-receipts";

function CounselDesk() {
  const [claim, setClaim] = useState("");
  const [note, setNote] = useState("The file is hashed in this browser. It is not uploaded.");
  const [last, setLast] = useState("");

  async function stamp(list: FileList | null) {
    const file = list?.[0];
    if (!file || !claim.trim()) {
      setNote("Write the claim, then choose the file.");
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const at = new Date().toISOString();
    const sha384 = sha384Hex(bytes);
    const message = utf8(existedCanonical({ fileName: file.name, sha384, claim: claim.trim(), at }));
    const keys = generateMlDsa65();
    const signature = signMlDsa65(message, keys.secretKey);
    if (!verifyMlDsa65(signature, message, keys.publicKey)) {
      setNote("The signature did not verify. Nothing was saved.");
      return;
    }
    const packed = {
      schema: "qv-existed@1",
      file: file.name,
      sha384,
      claim: claim.trim(),
      at,
      publicKey: toHex(keys.publicKey),
      signature: toHex(signature),
    };
    const prior = JSON.parse(localStorage.getItem(STORE) || "[]") as unknown[];
    localStorage.setItem(STORE, JSON.stringify([packed, ...prior].slice(0, 20)));
    downloadText(`${file.name}.existed.json`, JSON.stringify(packed, null, 2));
    setLast(packed.sha384);
    setNote("Receipt saved on this browser and downloaded. Take the file to the Evidence desk to check it. The file bytes are not in the receipt.");
  }

  return (
    <DeskFrame
      kicker="Inventor, journalist, lawyer"
      title="Inventor, journalist, lawyer"
      lede="Write what the file is, then choose it. The desk hashes it here and signs that statement with ML-DSA-65. The file stays on this computer. A later check only needs the receipt and the same file."
    >
      <label className="flex flex-col gap-1 font-mono text-xs text-mist">
        What this file is
        <input
          className="rounded-md border border-line-dark bg-panel p-2 text-sm text-foam"
          value={claim}
          onChange={(event) => setClaim(event.target.value)}
          placeholder="Lab note filed before the grant application"
        />
      </label>
      <input type="file" aria-label="File to stamp" onChange={(event) => void stamp(event.target.files)} />
      <p className="text-sm">{note}</p>
      {last ? <p className="font-mono text-xs text-mist">sha384 {last}</p> : null}
    </DeskFrame>
  );
}
