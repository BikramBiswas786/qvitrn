import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { DeskFrame, downloadText } from "@/components/hub/frame";
import { DeskGuide } from "@/components/hub/guide";
import { HubWalletBar } from "@/components/hub/wallet-bar";
import { ReceiptCard } from "@/components/hub/receipt";
import { anchorJob } from "@/lib/qvitrn/fns";
import { sha384Hex } from "@/lib/qvitrn/hash";
import { FILE_TOO_LARGE, HUB_CAPS, capCount } from "@/lib/hub/caps.mjs";
import { useWriteState } from "@/components/hub/paused";
import { buildJob, FILE_FINGERPRINT_PURPOSE, V2_FOOTER, logFromAnchor, sentenceFor, signJobForReceipt } from "@/lib/hub/write";
import { submitSharedTopic } from "@/lib/hub/user-pay";

export const Route = createFileRoute("/hub/counsel")({
  component: CounselDesk,
});

function CounselDesk() {
  const submit = useServerFn(anchorJob);
  const payAs = useServerFn(submitSharedTopic);
  const [claim, setClaim] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [payer, setPayer] = useState("desk");
  const [busy, setBusy] = useState(false);
  const writeState = useWriteState();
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
      const job = buildJob("file_proof", FILE_FINGERPRINT_PURPOSE, sha384);
      const { signer, seal } = signJobForReceipt(job, "claimant");
      const result = payer !== "desk"
        ? await payAs({ data: { accountId: payer, message: JSON.stringify({ v: "qv-hub-receipt@2", desk: "counsel", sha384 }) } })
        : await submit({ data: { job, publicKeyHex: signer.publicKey, signatureHex: signer.signature } });
      if (payer !== "desk" && result && "ok" in result && result.ok === false) {
        setNote(result.detail);
        return;
      }
      const log = payer !== "desk" && result && "sequence" in result
        ? { network: "hedera-testnet", topicId: "0.0.11345042", status: "anchored" as const, sequence: result.sequence, transactionId: result.transactionId }
        : logFromAnchor(result);
      const packed = seal({
        desk: "counsel",
        fileName: file.name,
        statement: claim.trim(),
        sha384,
        signedAt: new Date().toISOString(),
        logs: [log],
      });
      const sentence = sentenceFor([log], 1);
      downloadText(`${file.name}.receipt.json`, JSON.stringify(packed, null, 2));
      setCard({
        lattice: "Matches",
        hashLabel: sha384.slice(0, 16) + "…",
        logLabel: log.sequence ? `Sequence ${log.sequence} · paid by ${payer === "desk" ? "desk" : payer}` : "Not written",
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
      kicker="Record a file fingerprint"
      title="Record a file fingerprint"
      lede="Write what you are proving, then choose the file. This browser signs with ML-DSA-65. The claim stays in the receipt on this computer. It is not sent to the server. Only the file fingerprint goes on the public test log. Connect your Hedera wallet to pay the write. The operator account is not used."
    >
      <DeskGuide steps={[
        "Write what the file is. The claim stays on this computer.",
        "Choose the file. It is not uploaded.",
        "Connect HashPack, MetaMask on Hedera testnet, or the desk wallet.",
        "Press Sign and write the fingerprint. Keep the downloaded receipt.",
        "Drop the receipt and the same file on the Evidence desk.",
      ]} />
      <HubWalletBar onAccount={(id) => setPayer(id)} />
      <label className="flex flex-col gap-1 font-mono text-xs text-mist">
        What are you proving?
        <input
          id="counsel-claim"
          aria-describedby="counsel-claim-count claim-notice"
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
      <p id="claim-notice" className="font-mono text-xs text-mist">
        The claim stays in the receipt on this computer. It is not sent to the server. Only the file fingerprint is written to the public test log.
      </p>
      {claim.trim() ? (
        <div className="flex flex-col gap-1">
          <label htmlFor="counsel-file" className="font-mono text-xs text-mist">
            File to record
          </label>
          <input id="counsel-file" type="file" onChange={(event) => {
            const picked = event.target.files?.[0] ?? null;
            if (picked && picked.size > HUB_CAPS.fileBytes) {
              setFile(null);
              setNote(FILE_TOO_LARGE);
              return;
            }
            setFile(picked);
          }} />
        </div>
      ) : null}
      {file ? <p className="font-mono text-xs text-mist">{file.name}</p> : null}
      <button
        type="button"
        className="min-h-11 w-fit rounded-md bg-[#e85d04] px-4 font-mono text-sm text-[#1a0d09] disabled:opacity-60 aria-disabled:opacity-60"
        disabled={busy || !claim.trim() || !file}
        aria-disabled={writeState === "paused" ? true : undefined}
        aria-describedby={writeState === "paused" ? "write-paused-reason" : undefined}
        onClick={() => {
          if (writeState === "paused") return;
          void write();
        }}
      >
        {busy ? "Writing the fingerprint" : writeState === "paused" ? "Writing is paused" : "Sign and write the fingerprint"}
      </button>
      {writeState === "paused" ? (
        <p className="text-sm">Preview: writing to the public test log is paused right now. You can still write the claim and choose the file. Nothing will be recorded until writing resumes. You can still check an existing receipt.</p>
      ) : null}
      <p className="text-sm" role="status" aria-live="polite">{note}</p>
      {card ? (
        <ReceiptCard
          sentence={note}
          lattice={card.lattice}
          hashLabel={card.hashLabel}
          logLabel={card.logLabel}
          footer={V2_FOOTER}
        />
      ) : null}
      <p className="text-sm text-mist">
        This is not a post-quantum network account, not an RFC 3161 timestamp, and not a court order. The log is a test network. It does not confirm who held the key, and it isn't legal evidence.
      </p>
    </DeskFrame>
  );
}
