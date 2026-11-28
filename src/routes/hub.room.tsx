import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { DeskFrame, downloadText } from "@/components/hub/frame";
import { DeskGuide } from "@/components/hub/guide";
import { HubWalletBar } from "@/components/hub/wallet-bar";
import { ReceiptCard } from "@/components/hub/receipt";
import { useWriteState } from "@/components/hub/paused";
import { anchorJob } from "@/lib/qvitrn/fns";
import { sha384Hex } from "@/lib/qvitrn/hash";
import { buildJob, ROOM_PURPOSE, V2_FOOTER, logFromAnchor, sentenceFor, signJobWithKey, type HubLog, type HubSigner } from "@/lib/hub/write";
import {
  DESK2_COPY,
  KEY_FILE_WARNING,
  SAME_KEY_REFUSAL,
  approvalCopy,
  createReleaserKey,
  distinctKeys,
  exportKeyFile,
  getSessionKey,
  keyFingerprint,
  markBackedUp,
  parseKeyFile,
  sealHubReceipt,
  setSessionKey,
  shortFp,
} from "@/lib/hub/room-release";
import { retainFocus, trapTabKey } from "@/lib/hub/focus-trap";
import { FILE_TOO_LARGE, HUB_CAPS, capCount } from "@/lib/hub/caps.mjs";

export const Route = createFileRoute("/hub/room")({
  component: RoomDesk,
});

const NOT_RELEASED = "Not released. Two signatures from two distinct keys and two log lines are required.";

type Pending = { who: string; sha384: string; at: Date; index: number };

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
  const [pending, setPending] = useState<Pending | null>(null);
  const [, setTick] = useState(0);
  const [note, setNote] = useState<string>(DESK2_COPY.idle);
  const [receiptJson, setReceiptJson] = useState<{ name: string; text: string } | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const signButtons = useRef<Record<string, HTMLButtonElement | null>>({});

  const refresh = () => setTick((n) => n + 1);

  useEffect(() => {
    if (!pending) return;
    const panel = panelRef.current;
    panelRef.current?.focus();
    const onFocusIn = (event: FocusEvent) => {
      if (panel) retainFocus(panel, event.target);
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, [pending]);

  function cancelApproval() {
    const who = pending?.who;
    setPending(null);
    if (who) setTimeout(() => signButtons.current[who]?.focus(), 0);
  }
  const keyCount = distinctKeys(signers).length;
  const ready = releasers.length >= 2 && file && signers.length >= 2 && keyCount >= 2;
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

  function chooseFile(next: File | null) {
    // A signature covers one file. A different file means starting the approvals again.
    setFile(next);
    setSigners([]);
    setLogs([]);
    setReceiptJson(null);
    setPending(null);
  }

  function keyInUseElsewhere(who: string, publicKey: string): boolean {
    return releasers.some((other) => other !== who && getSessionKey(other)?.publicKey.toLowerCase() === publicKey.toLowerCase());
  }

  function createKey(who: string) {
    // Never regenerate: a releaser who already has a key keeps it.
    if (getSessionKey(who)) return;
    setSessionKey(createReleaserKey(who));
    setNote(`Key created for ${who}. Download the key backup before approving.`);
    refresh();
  }

  function downloadBackup(who: string) {
    const key = getSessionKey(who);
    if (!key) return;
    downloadText(`${who.replace(/[^A-Za-z0-9_-]+/g, "_")}.qv-hub-key.json`, exportKeyFile(key));
    markBackedUp(who);
    setNote(`Key backup for ${who} downloaded. ${KEY_FILE_WARNING}`);
    refresh();
  }

  async function loadKey(who: string, picked: File | null) {
    if (!picked) return;
    const parsed = parseKeyFile(await picked.text());
    if (!parsed.ok) {
      setNote(parsed.detail);
      return;
    }
    if (keyInUseElsewhere(who, parsed.key.publicKey)) {
      setNote(SAME_KEY_REFUSAL);
      return;
    }
    setSessionKey({ ...parsed.key, name: who });
    setNote(`Key loaded for ${who}.`);
    refresh();
  }

  async function review(who: string) {
    if (!file) {
      setNote("Choose the file first.");
      return;
    }
    const key = getSessionKey(who);
    if (!key?.backedUp) {
      setNote(`Create ${who}'s key and download its backup first.`);
      return;
    }
    const sha384 = sha384Hex(new Uint8Array(await file.arrayBuffer()));
    const others = signers.filter((item) => item.name !== who).length;
    setPending({ who, sha384, at: new Date(), index: Math.min(2, others + 1) });
  }

  function confirm() {
    if (!pending || !file) return;
    const key = getSessionKey(pending.who);
    if (!key?.backedUp) return;
    const others = signers.filter((item) => item.name !== pending.who);
    if (others.some((item) => item.publicKey.toLowerCase() === key.publicKey.toLowerCase())) {
      setNote(SAME_KEY_REFUSAL);
      setPending(null);
      return;
    }
    const job = buildJob("room_release", ROOM_PURPOSE, pending.sha384);
    const signer = signJobWithKey(job, "releaser", key);
    const next = [...others, signer];
    setSigners(next);
    setPending(null);
    setNote(next.length < 2 ? DESK2_COPY.firstSigned(shortFp(keyFingerprint(key.publicKey))) : DESK2_COPY.bothSigned);
    setTimeout(() => signButtons.current[pending.who]?.focus(), 0);
  }

  async function writeBoth() {
    if (!file || signers.length < 2) {
      setNote(NOT_RELEASED);
      return;
    }
    if (distinctKeys(signers).length < 2) {
      setNote(SAME_KEY_REFUSAL);
      return;
    }
    setBusy(true);
    const next: HubLog[] = [];
    try {
      for (const signer of signers) {
        const result = await submit({ data: { job: signer.job, publicKeyHex: signer.publicKey, signatureHex: signer.signature } });
        next.push(logFromAnchor(result));
      }
      const keys = signers.map((signer) => getSessionKey(signer.name ?? ""));
      if (keys.some((key) => !key)) throw new Error("A signing key is no longer in this tab. The receipt was not sealed.");
      const packed = sealHubReceipt(
        {
          desk: "room",
          fileName: file.name,
          statement: room.trim(),
          sha384: signers[0].job.payloadSha384,
          signedAt: new Date().toISOString(),
          logs: next,
        },
        signers,
        keys.filter((key): key is NonNullable<typeof key> => Boolean(key)),
      );
      const [a, b] = distinctKeys(signers);
      const landed = next.filter((row) => row.status === "anchored" && row.sequence).length;
      setLogs(next);
      setNote(landed === 1 ? DESK2_COPY.partial : sentenceFor(next, 2, [shortFp(keyFingerprint(a)), shortFp(keyFingerprint(b))]));
      const text = JSON.stringify(packed, null, 2);
      setReceiptJson({ name: `${file.name}.receipt.json`, text });
      downloadText(`${file.name}.receipt.json`, text);
    } catch (err) {
      setNote(err instanceof Error ? err.message : NOT_RELEASED);
    } finally {
      setBusy(false);
    }
  }

  const btn = "min-h-11 w-fit rounded-md border border-[#e85d04] px-4 font-mono text-sm";
  return (
    <DeskFrame
      kicker={DESK2_COPY.kicker}
      title={DESK2_COPY.title}
      lede={DESK2_COPY.lede}
    >
      <DeskGuide steps={[
        "Name the room. The name stays on this computer.",
        "Add two key holders. Create a key for each and download the backup.",
        "Choose the file, then sign as each name.",
        "Connect a wallet and press Write both hashes. A lost key cannot be recovered.",
      ]} />
      <HubWalletBar onAccount={() => undefined} />
      <label htmlFor="room-name" className="flex flex-col gap-1 font-mono text-xs text-mist">
        Room
        <input id="room-name" aria-describedby="room-name-count" className="rounded-md border border-line-dark bg-panel p-2 text-sm text-foam" value={room} maxLength={HUB_CAPS.nameChars} onChange={(event) => setRoom(event.target.value)} />
      </label>
      <p id="room-name-count" className="font-mono text-xs text-mist">
        {capCount(room.length, HUB_CAPS.nameChars)}
      </p>
      <p className="font-mono text-xs text-mist">
        The room name stays in the receipt on this computer. The server receives the file fingerprint, not the name.
      </p>
      <div className="flex flex-col gap-1">
        <label htmlFor="room-key-holder" className="font-mono text-xs text-mist">
          {DESK2_COPY.nameLabel}
        </label>
        <div className="flex flex-wrap gap-2">
          <input id="room-key-holder" aria-describedby="room-key-holder-count room-key-holder-note" className="min-h-11 flex-1 rounded-md border border-line-dark bg-panel px-2 text-sm" maxLength={HUB_CAPS.nameChars} value={name} onChange={(event) => setName(event.target.value)} />
          <button type="button" className="min-h-11 rounded-md border border-[#e85d04] px-3 font-mono text-sm" onClick={addReleaser}>
            {DESK2_COPY.addButton}
          </button>
        </div>
        <p id="room-key-holder-count" className="font-mono text-xs text-mist">
          {capCount(name.length, HUB_CAPS.nameChars)}
        </p>
        <p id="room-key-holder-note" className="font-mono text-xs text-mist">
          {DESK2_COPY.holderNote}
        </p>
      </div>
      <p className="font-mono text-xs text-mist">
        Keys stay in this tab until you close or reload it. A key file you download is the only copy. {KEY_FILE_WARNING}
      </p>
      <ul className="flex flex-col gap-3 font-mono text-xs text-mist">
        {releasers.map((who) => {
          const key = getSessionKey(who);
          return (
            <li key={who} className="flex flex-col gap-2">
              <span>
                {who}
                {key ? ` · key ${shortFp(keyFingerprint(key.publicKey))} · ${key.backedUp ? "backup saved" : "backup not downloaded yet"}` : " · no key yet"}
              </span>
              <span className="flex flex-wrap gap-2">
                {!key ? (
                  <button type="button" className={btn} onClick={() => createKey(who)}>
                    Create key for {who}
                  </button>
                ) : null}
                {key && !key.backedUp ? (
                  <button type="button" className={btn} onClick={() => downloadBackup(who)}>
                    Download key backup for {who}
                  </button>
                ) : null}
                {!key ? (
                  <label className={`${btn} inline-flex cursor-pointer items-center`}>
                    Load key file for {who}
                    <input type="file" accept="application/json,.json" className="sr-only" aria-label={`Load key file for ${who}`} onChange={(event) => void loadKey(who, event.target.files?.[0] ?? null)} />
                  </label>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
      {releasers.length >= 2 ? (
        <div className="flex flex-col gap-1">
          <label htmlFor="room-file" className="font-mono text-xs text-mist">
            File to release
          </label>
          <input id="room-file" type="file" onChange={(event) => {
            const picked = event.target.files?.[0] ?? null;
            if (picked && picked.size > HUB_CAPS.fileBytes) {
              chooseFile(null);
              setNote(FILE_TOO_LARGE);
              return;
            }
            chooseFile(picked);
          }} />
        </div>
      ) : null}
      {file ? <p className="font-mono text-xs text-mist">{file.name}</p> : null}
      {file
        ? releasers.map((who) => (
            <button key={who} type="button" ref={(el) => { signButtons.current[who] = el; }} className={btn} disabled={!getSessionKey(who)?.backedUp} onClick={() => void review(who)}>
              Sign as {who}
            </button>
          ))
        : null}
      {pending && file ? (
        <div
          ref={panelRef}
          tabIndex={-1}
          className="flex flex-col gap-2 rounded-md border border-line-dark p-3"
          role="dialog"
          aria-modal="true"
          aria-labelledby="room-approval-title"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              cancelApproval();
              return;
            }
            if (panelRef.current) trapTabKey(panelRef.current, event);
          }}
        >
          <h2 id="room-approval-title" className="text-sm">
            Approval {pending.index} of 2
          </h2>
          <p className="text-sm">{approvalCopy({ index: pending.index, fileName: file.name, fingerprint: shortFp(pending.sha384), room, at: pending.at })}</p>
          <p className="font-mono text-xs text-mist">{DESK2_COPY.keyDisclaimer}</p>
          <span className="flex flex-wrap gap-2">
            <button type="button" className="min-h-11 w-fit rounded-md bg-[#e85d04] px-4 font-mono text-sm text-[#1a0d09]" onClick={confirm}>
              Sign with this key
            </button>
            <button type="button" className={btn} onClick={cancelApproval}>
              Cancel
            </button>
          </span>
        </div>
      ) : null}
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
      <p className="text-sm" role="status" aria-live="polite">
        {note}
      </p>
      {receiptJson ? (
        <button type="button" className={btn} onClick={() => downloadText(receiptJson.name, receiptJson.text)}>
          Download the receipt
        </button>
      ) : null}
      {logs.length > 0 ? (
        <ReceiptCard
          sentence={note}
          lattice={written === 2 ? "Matches" : "One of two"}
          hashLabel="Ready"
          logLabel={written === 2 ? logs.map((row) => row.sequence ?? "").filter(Boolean).join(", ") : "Not written"}
          footer={V2_FOOTER}
        />
      ) : null}
    </DeskFrame>
  );
}
