import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { DeskFrame, downloadText } from "@/components/hub/frame";
import { ReceiptCard } from "@/components/hub/receipt";
import { anchorJob } from "@/lib/qvitrn/fns";
import { sha384Hex } from "@/lib/qvitrn/hash";
import { FILE_TOO_LARGE, HUB_CAPS, capCount } from "@/lib/hub/caps.mjs";
import { buildJob, HUB_SCHEMA, logFromAnchor, sentenceFor, signJob, type HubReceipt } from "@/lib/hub/write";

export const Route = createFileRoute("/hub/counsel")({
  component: CounselDesk,
});

function CounselDesk() {
  const submit = useServerFn(anchorJob);
  const [claim, setClaim] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("Write the claim, then choose the file. No wallet.");
  const [card, setCard] = useState<{ lattice: string; hashLabel: string; logLabel: string } | null>(null);

  async function write() {
    if (!claim.trim() || !file) {
      setNote("Write the claim, then choose the file.");
      return;
    }
    setBusy(true);
    setCard(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const sha384 = sha384Hex(bytes);
      const job = buildJob("file_proof", claim, sha384);
      const signer = signJob(job, "claimant");
      const result = await submit({ data: { job, publicKeyHex: signer.publicKey, signatureHex: signer.signature } });
      const log = logFromAnchor(result);
      const packed: HubReceipt = {
        schema: HUB_SCHEMA,
        desk: "counsel",
        fileName: file.name,
        statement: claim.trim(),
        sha384,
        signedAt: new Date().toISOString(),
        signers: [signer],
        logs: [log],
      };
      const sentence = sentenceFor([log], 1);
      downloadText(`${file.name}.receipt.json`, JSON.stringify(packed, null, 2));
      setCard({
        lattice: "Matches",
        hashLabel: sha384.slice(0, 16) + "…",
        logLabel: log.sequence ? `Sequence ${log.sequence}` : "Not written",
      });
      setNote(sentence);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Nothing was written. No sequence.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DeskFrame
      kicker="Inventor, journalist, lawyer"
      title="Inventor, journalist, lawyer"
      lede="What are you proving? Then the file. This browser signs the claim with ML-DSA-65 and writes the SHA-384 to the Hedera testnet topic. No wallet. The file stays on this computer."
    >
      <label className="flex flex-col gap-1 font-mono text-xs text-mist">
        What are you proving?
        <input
          id="counsel-claim"
          aria-describedby="counsel-claim-count"
          className="rounded-md border border-line-dark bg-panel p-2 text-sm text-foam"
          value={claim}
          maxLength={HUB_CAPS.claimChars}
          onChange={(event) => setClaim(event.target.value)}
          placeholder="Lab note filed before the grant application"
        />
      </label>
      <p id="counsel-claim-count" className="font-mono text-xs text-mist">
        {capCount(claim.length, HUB_CAPS.claimChars)}
      </p>
      {claim.trim() ? (
        <input type="file" aria-label="File to stamp" onChange={(event) => {
          const picked = event.target.files?.[0] ?? null;
          if (picked && picked.size > HUB_CAPS.fileBytes) {
            setFile(null);
            setNote(FILE_TOO_LARGE);
            return;
          }
          setFile(picked);
        }} />
      ) : null}
      {file ? <p className="font-mono text-xs text-mist">{file.name}</p> : null}
      <button
        type="button"
        className="min-h-11 w-fit rounded-md bg-[#e85d04] px-4 font-mono text-sm text-[#1a0d09] disabled:opacity-60"
        disabled={busy || !claim.trim() || !file}
        onClick={() => void write()}
      >
        {busy ? "Writing the hash" : "Sign and write the hash"}
      </button>
      <p className="text-sm" role="status">{note}</p>
      {card ? <ReceiptCard sentence={note} lattice={card.lattice} hashLabel={card.hashLabel} logLabel={card.logLabel} /> : null}
      <p className="text-sm text-mist">
        This is not a post-quantum Hedera account, not an RFC 3161 timestamp, and not a court order. The topic is testnet. The same hash can be sealed on the Starknet seat or recorded on Midnight. Those are separate writes. Neither verifies ML-DSA inside the chain.
      </p>
    </DeskFrame>
  );
}
