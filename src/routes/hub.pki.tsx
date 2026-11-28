import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { DeskFrame, downloadText } from "@/components/hub/frame";
import { classifyInventory, inventoryCanonical } from "@/lib/hub/desk.mjs";
import { toHex, utf8 } from "@/lib/qvitrn/bytes";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "@/lib/qvitrn/mldsa";

export const Route = createFileRoute("/hub/pki")({
  component: PkiDesk,
});

type Row = { item: string; kind: string; next: string; note: string };

function PkiDesk() {
  const [blob, setBlob] = useState("TLS ECDHE-RSA on the VPN\nIssuer ECDSA P-256\nML-KEM-768 on the new gateway\nAES-256-GCM disk");
  const [rows, setRows] = useState<Row[]>([]);
  const [receipt, setReceipt] = useState("");

  function scan() {
    setRows(classifyInventory(blob) as Row[]);
    setReceipt("");
  }

  function signInventory() {
    const message = utf8(inventoryCanonical(rows));
    const keys = generateMlDsa65();
    const signature = signMlDsa65(message, keys.secretKey);
    const ok = verifyMlDsa65(signature, message, keys.publicKey);
    const packed = {
      schema: "qv-pki-inventory@1",
      signedAt: new Date().toISOString(),
      rows,
      publicKey: toHex(keys.publicKey),
      signature: toHex(signature),
      verified: ok,
    };
    const text = JSON.stringify(packed, null, 2);
    setReceipt(ok ? "Inventory signed with ML-DSA-65. The list is in the file. No certificate was issued." : "The signature did not verify.");
    if (ok) downloadText(`pki-inventory-${packed.signedAt.slice(0, 10)}.json`, text);
  }

  return (
    <DeskFrame
      kicker="Bank, defense, hospital"
      title="Bank, defense, hospital"
      lede="Paste the algorithms you already run. The desk marks RSA, ECDH and ECDSA for replacement before 2030 and 2035, and leaves ML-KEM, ML-DSA and AES-256 alone. This is the inventory. It is not an HSM and it does not issue certificates."
    >
      <textarea
        className="min-h-36 w-full rounded-md border border-line-dark bg-panel p-3 font-mono text-sm"
        value={blob}
        onChange={(event) => setBlob(event.target.value)}
        aria-label="Algorithm inventory"
      />
      <button type="button" className="min-h-11 rounded-md bg-[#e85d04] px-4 font-mono text-sm text-[#1a0d09]" onClick={scan}>
        Classify
      </button>
      {rows.length > 0 ? (
        <table className="w-full text-left text-sm">
          <thead className="font-mono text-[10px] tracking-widest text-mist uppercase">
            <tr>
              <th className="py-2 pr-2">Item</th>
              <th className="py-2 pr-2">Mark</th>
              <th className="py-2">Replace with</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.item} className="border-t border-line-dark align-top">
                <td className="py-2 pr-2">{row.item}</td>
                <td className="py-2 pr-2 font-mono text-xs">{row.kind}</td>
                <td className="py-2">
                  {row.next}
                  <span className="mt-1 block text-xs text-mist">{row.note}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {rows.length > 0 ? (
        <button type="button" className="min-h-11 rounded-md border border-[#e85d04] px-4 font-mono text-sm" onClick={signInventory}>
          Sign this inventory
        </button>
      ) : null}
      {receipt ? <p className="font-mono text-sm">{receipt}</p> : null}
      <p className="text-sm text-mist">
        Check a signed file by pasting it on the Evidence desk. The public key and the signature travel with the list. The secret key is not saved.
      </p>
    </DeskFrame>
  );
}
