import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { DeskFrame, downloadText } from "@/components/hub/frame";
import { ReceiptCard } from "@/components/hub/receipt";
import { useWriteState } from "@/components/hub/paused";
import { anchorJob } from "@/lib/qvitrn/fns";
import { sha384Hex } from "@/lib/qvitrn/hash";
import { FILE_TOO_LARGE, HUB_CAPS, capCount } from "@/lib/hub/caps.mjs";
import { buildJob, HUB_SCHEMA, logFromAnchor, sentenceFor, signJob, type HubLog, type HubReceipt, type HubSigner } from "@/lib/hub/write";

export const Route = createFileRoute("/hub/room")({
  component: RoomDesk,
});

function RoomDesk() {
  const submit = useServerFn(anchorJob);
  const writeState = useWriteState();
  const [room, setRoom] = useState("Series B data room");
  const [name, setName] = useState("");
  const [releasers, setReleasers] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [signers, setSigners] = useState<HubSigner[]>([]);
  const [logs, setLogs] = useState<HubLog[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("Add two releasers, then the file.");

  const ready = releasers.length >= 2 && file && signers.length >= 2 && new Set(signers.map((item) => item.publicKey)).size >= 2;
  const written = useMemo(() => logs.filter((row) => row.status === "anchored" && row.sequence).length, [logs]);

  function addReleaser() {
    const who = name.trim();
    if (!who || releasers.includes(who)) return;
    if (releasers.length >= HUB_CAPS.holders) {
      setNote(`You can add up to ${HUB_CAPS.holders} names.`);
      return;
    }
    setReleasers((prev) => [...prev, who]);
    setName("");
  }

  async function signAs(who: string) {
    if (!file) {
      setNote("Choose the file first.");
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sha384 = sha384Hex(bytes);
    const job = buildJob("room_release", `${room} · ${who}`, sha384);
    const signer = signJob(job, "releaser", who);
    setSigners((prev) => {
      const next = [...prev.filter((item) => item.name !== who), signer];
      const keys = new Set(next.map((item) => item.publicKey));
      if (keys.size < next.length) {
        setNote("A second signature from the same public key is refused.");
        return prev;
      }
      setNote(`${who} signed. ${next.length < 2 ? "A second releaser still has to sign." : "Both releasers signed. Write both hashes."}`);
      return next;
    });
  }

  async function writeBoth() {
    if (!file || signers.length < 2) {
      setNote("Not released. Two different releasers and two log lines are required.");
      return;
    }
    setBusy(true);
    const next: HubLog[] = [];
    try {
      for (const signer of signers) {
        const result = await submit({ data: { job: signer.job, publicKeyHex: signer.publicKey, signatureHex: signer.signature } });
        next.push(logFromAnchor(result));
      }
      const packed: HubReceipt = {
        schema: HUB_SCHEMA,
        desk: "room",
        fileName: file.name,
        statement: room,
        sha384: signers[0].job.payloadSha384,
        signedAt: new Date().toISOString(),
        signers,
        logs: next,
      };
      setLogs(next);
      setNote(sentenceFor(next, 2));
      downloadText(`${file.name}.receipt.json`, JSON.stringify(packed, null, 2));
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Not released. Two different releasers and two log lines are required.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DeskFrame
      kicker="M&A or biotech data room"
      title="M&A or biotech data room"
      lede="Name two releasers, then the file. Each signs with a different ML-DSA-65 key. Both hashes are written to the Hedera testnet topic. No viewer list, no watermark, no open tracking."
    >
      <label className="flex flex-col gap-1 font-mono text-xs text-mist">
        Room
        <input id="room-name" aria-describedby="room-name-count" className="rounded-md border border-line-dark bg-panel p-2 text-sm text-foam" value={room} maxLength={HUB_CAPS.nameChars} onChange={(event) => setRoom(event.target.value)} />
      </label>
      <p id="room-name-count" className="font-mono text-xs text-mist">
        {capCount(room.length, HUB_CAPS.nameChars)}
      </p>
      <div className="flex flex-col gap-1">
        <label htmlFor="room-holder-name" className="text-sm">
          Releaser name
        </label>
        <div className="flex flex-wrap gap-2">
          <input id="room-holder-name" aria-describedby="room-holder-count" className="min-h-11 flex-1 rounded-md border border-line-dark bg-panel px-2 text-sm" placeholder="Releaser" maxLength={HUB_CAPS.nameChars} value={name} onChange={(event) => setName(event.target.value)} />
          <button type="button" className="min-h-11 rounded-md border border-[#e85d04] px-3 font-mono text-sm" onClick={addReleaser}>
            Add releaser
          </button>
        </div>
        <p id="room-holder-count" className="font-mono text-xs text-mist">
          {capCount(name.length, HUB_CAPS.nameChars)}
        </p>
      </div>
      <ul className="font-mono text-xs text-mist">
        {releasers.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      {releasers.length >= 2 ? (
        <input type="file" aria-label="File to release" onChange={(event) => {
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
      {file
        ? releasers.map((item) => (
            <button key={item} type="button" className="min-h-11 w-fit rounded-md border border-[#e85d04] px-4 font-mono text-sm" onClick={() => void signAs(item)}>
              Sign as {item}
            </button>
          ))
        : null}
      {ready ? (
        <button
          type="button"
          className="min-h-11 w-fit rounded-md bg-[#e85d04] px-4 font-mono text-sm text-[#1a0d09] disabled:opacity-60 aria-disabled:opacity-60"
          disabled={busy}
          aria-disabled={writeState === "paused" ? true : undefined}
          aria-describedby={writeState === "paused" ? "write-paused-reason" : undefined}
          onClick={() => {
            if (writeState === "paused") return;
            void writeBoth();
          }}
        >
          {busy ? "Writing both hashes" : writeState === "paused" ? "Writing is paused" : "Write both hashes"}
        </button>
      ) : null}
      <p className="text-sm" role="status">{note}</p>
      {logs.length > 0 ? (
        <ReceiptCard
          sentence={note}
          lattice={written === 2 ? "Matches" : "One of two"}
          hashLabel="Ready"
          logLabel={written === 2 ? logs.map((row) => row.sequence).join(", ") : "Not written"}
        />
      ) : null}
    </DeskFrame>
  );
}
