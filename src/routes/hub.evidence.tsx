import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { DeskFrame } from "@/components/hub/frame";
import { ReceiptCard } from "@/components/hub/receipt";
import { checkSeal } from "@/lib/qvitrn/fns";
import { sha384Hex } from "@/lib/qvitrn/hash";
import { evaluateEvidence } from "@/lib/hub/evidence.mjs";

export const Route = createFileRoute("/hub/evidence")({
  component: EvidenceDesk,
});

function EvidenceDesk() {
  const lookup = useServerFn(checkSeal);
  const [raw, setRaw] = useState("");
  const [verdict, setVerdict] = useState("Drop the receipt, then the file.");
  const [lattice, setLattice] = useState("Not checked");
  const [hashLabel, setHashLabel] = useState("Not checked");
  const [logLabel, setLogLabel] = useState("Not checked");
  const [needFile, setNeedFile] = useState(false);

  function show(result: Awaited<ReturnType<typeof evaluateEvidence>>) {
    setVerdict(result.sentence);
    setLattice(result.rows.signature);
    setHashLabel(result.rows.file);
    setLogLabel(result.rows.log);
    setNeedFile(result.needFile);
  }

  async function readReceipt(text: string) {
    setRaw(text);
    show(await evaluateEvidence({ raw: text }));
  }

  async function checkFile(list: FileList | null) {
    const file = list?.[0];
    if (!file || !raw) {
      setVerdict("Drop the receipt, then the file.");
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const text = await file.text();
    show(await evaluateEvidence({ raw, file: { sha384: sha384Hex(bytes), text }, lookup: (query) => lookup({ data: query }) }));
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
        onChange={(event) => void readReceipt(event.target.value)}
      />
      {needFile ? <input className="block" type="file" aria-label="File to check" onChange={(event) => void checkFile(event.target.files)} /> : null}
      <ReceiptCard sentence={verdict} lattice={lattice} hashLabel={hashLabel} logLabel={logLabel} />
    </DeskFrame>
  );
}
