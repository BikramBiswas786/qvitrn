import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { DeskFrame, downloadText } from "@/components/hub/frame";
import { DeskGuide } from "@/components/hub/guide";
import { HubWalletBar } from "@/components/hub/wallet-bar";
import { ReceiptCard } from "@/components/hub/receipt";
import { classifyInventoryChecked, inventoryCanonical, rowKey, type Row } from "@/lib/hub/desk.mjs";
import { anchorJob } from "@/lib/qvitrn/fns";
import { sha384Text } from "@/lib/qvitrn/hash";
import { useWriteState } from "@/components/hub/paused";
import { buildJob, INVENTORY_PURPOSE, V2_FOOTER, logFromAnchor, sentenceFor, signJobForReceipt } from "@/lib/hub/write";
import { approveTopicWrite } from "@/lib/hub/wallet-sign";

export const Route = createFileRoute("/hub/pki")({
  component: PkiDesk,
});

const MARK = { keep: "Keep", replace: "Replace", review: "Review" } as const;

/** The visible mark is the plain word. The part of the label after it is shown as a qualifier. */
function markParts(row: Row) {
  const word = MARK[row.kind];
  const rest = row.label.startsWith(row.kind) ? row.label.slice(row.kind.length).trim() : row.label;
  return { word, rest };
}

function PkiDesk() {
  const submit = useServerFn(anchorJob);
  const [blob, setBlob] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [signed, setSigned] = useState(false);
  const [logLabel, setLogLabel] = useState("Not written");
  const writeState = useWriteState();
  const [cnsa, setCnsa] = useState(false);
  const [payer, setPayer] = useState("desk");

  function mark() {
    const checked = classifyInventoryChecked(blob, { cnsa });
    setRows(checked.rows);
    setSigned(false);
    setNote(checked.message);
  }

  function setMode(next: boolean) {
    setCnsa(next);
    setSigned(false);
    if (rows.length === 0) return;
    const checked = classifyInventoryChecked(blob, { cnsa: next });
    setRows(checked.rows);
    const modeName = next ? "CNSA 2.0" : "Default";
    setNote(checked.message || `Mode changed to ${modeName}. The list was marked again.`);
  }

  async function write() {
    if (rows.length === 0) {
      setNote("Paste the algorithms, then mark the list.");
      return;
    }
    setBusy(true);
    try {
      const body = inventoryCanonical(rows);
      const sha384 = sha384Text(body);
      const job = buildJob("algorithm_inventory", INVENTORY_PURPOSE, sha384);
      const { signer, seal } = signJobForReceipt(job, "claimant");
      const message = JSON.stringify({ v: "qv-hub-receipt@2", desk: "pki", sha384 });
      const result = payer !== "desk"
        ? await approveTopicWrite(payer, message).then((approved) => ({ ok: true as const, sequence: "", transactionId: approved.transactionId }))
        : await submit({ data: { job, publicKeyHex: signer.publicKey, signatureHex: signer.signature } });
      const log = logFromAnchor(result);
      const packed = seal({
        desk: "pki",
        fileName: "algorithm-inventory.txt",
        statement: INVENTORY_PURPOSE,
        sha384,
        signedAt: new Date().toISOString(),
        logs: [log],
      });
      const sentence = log.status === "anchored"
        ? "This inventory is the receipt. Signed with ML-DSA-65. The hash is on the log. It is an advisory list. It does not prove compliance."
        : sentenceFor([log], 1);
      downloadText("algorithm-inventory.txt", body);
      downloadText("algorithm-inventory.receipt.json", JSON.stringify(packed, null, 2));
      setSigned(true);
      setLogLabel(log.sequence ? `Sequence ${log.sequence}` : "Not written");
      setNote(sentence);
    } catch (err) {
      setSigned(false);
      setNote(err instanceof Error ? err.message : "Nothing was saved. Paste the algorithms, or the signature did not verify.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DeskFrame
      kicker="Check our readiness"
      title="Check our readiness"
      lede="Paste the algorithms you use today. The desk marks each line Keep, Replace, or Review. You can sign the list and write its fingerprint to the test log. This is not an HSM, it does not issue a certificate, and it does not prove compliance."
    >
      <DeskGuide />
      <HubWalletBar onAccount={(id) => setPayer(id)} />
      <label className="flex flex-col gap-1 font-mono text-xs text-mist">
        Paste the algorithms you use today
        <textarea
          className="min-h-36 w-full rounded-md border border-line-dark bg-panel p-3 font-mono text-sm text-foam"
          value={blob}
          onChange={(event) => setBlob(event.target.value)}
          aria-label="Paste the algorithms you use today"
        />
      </label>
      <label className="flex flex-col gap-1 font-mono text-xs text-mist">
        Or upload a list
        <input
          type="file"
          accept=".txt,.csv,.md"
          aria-label="Upload an algorithm list"
          onChange={async (event) => {
            const picked = event.target.files?.[0];
            if (!picked) return;
            setBlob(await picked.text());
          }}
        />
      </label>
      <fieldset className="flex flex-col gap-1 font-mono text-xs text-mist">
        <legend className="mb-1">Mode</legend>
        <div className="flex gap-4">
          <label className="flex items-center gap-2">
            <input type="radio" name="pki-mode" checked={!cnsa} onChange={() => setMode(false)} />
            Default
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="pki-mode" checked={cnsa} onChange={() => setMode(true)} aria-describedby="pki-cnsa-help" />
            CNSA 2.0
          </label>
        </div>
        <p id="pki-cnsa-help">CNSA 2.0 uses larger approved sizes. An algorithm marked Review here is not broken; it is smaller than this mode asks for.</p>
      </fieldset>
      <button type="button" className="min-h-11 w-fit rounded-md bg-[#e85d04] px-4 font-mono text-sm text-[#1a0d09]" onClick={mark}>
        Mark the list
      </button>
      {rows.length > 0 ? (
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Marked inventory</caption>
          <thead className="font-mono text-[10px] tracking-widest text-mist uppercase">
            <tr>
              <th className="py-2 pr-2">Item</th>
              <th className="py-2 pr-2">Mark</th>
              <th className="py-2">Next step</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={rowKey(row, index)} className="border-t border-line-dark align-top">
                <td className="py-2 pr-2">{row.item}</td>
                <td className="py-2 pr-2 font-mono text-xs">
                  {markParts(row).word}
                  {markParts(row).rest ? <span className="block text-mist">{markParts(row).rest}</span> : null}
                </td>
                <td className="py-2">
                  {row.next}
                  <span className="mt-1 block text-xs text-mist">
                    {row.note}
                    {row.ref ? (
                      <>
                        {" "}
                        <a className="underline" href={row.ref} target="_blank" rel="noreferrer">
                          NIST IR 8547<span className="sr-only"> (opens in a new tab)</span>
                        </a>
                      </>
                    ) : null}
                  </span>
                  {row.found.length > 1 ? (
                    <span className="mt-1 block text-xs text-mist">
                      Found: {row.found.map((hit) => `${hit.name} (${hit.kind})`).join(", ")}
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {rows.length > 0 ? (
        <button
          type="button"
          className="min-h-11 w-fit rounded-md border border-[#e85d04] px-4 font-mono text-sm disabled:opacity-60 aria-disabled:opacity-60"
          disabled={busy}
          aria-disabled={writeState === "paused" ? true : undefined}
          aria-describedby={writeState === "paused" ? "write-paused-reason" : undefined}
          onClick={() => {
            if (writeState === "paused") return;
            void write();
          }}
        >
          {busy ? "Waiting for the wallet" : writeState === "paused" ? "Writing is paused" : payer === "desk" ? "Sign and write the hash" : "Approve in wallet"}
        </button>
      ) : null}
      <div role="status" aria-live="polite">{note ? <p className="text-sm">{note}</p> : null}</div>
      {signed ? <ReceiptCard sentence={note} lattice="Matches" hashLabel="Inventory" logLabel={logLabel} footer={V2_FOOTER} /> : null}
      <p className="text-sm text-mist">No charge. Drop the inventory text and the receipt on the Evidence desk. The secret key is not saved.</p>
    </DeskFrame>
  );
}
