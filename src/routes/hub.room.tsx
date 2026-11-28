import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { DeskFrame, downloadText } from "@/components/hub/frame";
import { releaseCanonical } from "@/lib/hub/desk.mjs";
import { toHex, utf8 } from "@/lib/qvitrn/bytes";
import { sha384Hex } from "@/lib/qvitrn/hash";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "@/lib/qvitrn/mldsa";

export const Route = createFileRoute("/hub/room")({
  component: RoomDesk,
});

type FileRow = { name: string; sha384: string; size: number };
type LogRow = { at: string; member: string; file: string; sha384: string; watermark: string };
type Release = { member: string; publicKey: string; signature: string };

function RoomDesk() {
  const [room, setRoom] = useState("Series B data room");
  const [watermark, setWatermark] = useState("Counsel copy. Not for forwarding.");
  const [member, setMember] = useState("");
  const [role, setRole] = useState<"viewer" | "releaser">("viewer");
  const [members, setMembers] = useState<Array<{ name: string; role: "viewer" | "releaser" }>>([]);
  const [files, setFiles] = useState<FileRow[]>([]);
  const [picked, setPicked] = useState("");
  const [opener, setOpener] = useState("");
  const [log, setLog] = useState<LogRow[]>([]);
  const [condition, setCondition] = useState("Release when both counsel have signed.");
  const [releases, setReleases] = useState<Release[]>([]);
  const [note, setNote] = useState("");

  const released = useMemo(() => {
    const file = files.find((item) => item.sha384 === picked);
    if (!file) return false;
    const message = utf8(releaseCanonical({ room, sha384: file.sha384, condition }));
    const good = releases.filter((item) => {
      try {
        return verifyMlDsa65(hexToBytes(item.signature), message, hexToBytes(item.publicKey));
      } catch {
        return false;
      }
    });
    return new Set(good.map((item) => item.member)).size >= 2;
  }, [releases, files, picked, room, condition]);

  async function addFile(list: FileList | null) {
    const file = list?.[0];
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const row = { name: file.name, sha384: sha384Hex(bytes), size: bytes.length };
    setFiles((prev) => [row, ...prev.filter((item) => item.sha384 !== row.sha384)]);
    setPicked(row.sha384);
    setNote("The hash is kept. The file bytes were not stored.");
  }

  function recordOpen() {
    const file = files.find((item) => item.sha384 === picked);
    if (!file || !opener.trim()) {
      setNote("Name the person and choose a file.");
      return;
    }
    const row = { at: new Date().toISOString(), member: opener.trim(), file: file.name, sha384: file.sha384, watermark };
    setLog((prev) => [row, ...prev]);
    setNote(`${row.member} opened ${row.file}. The watermark is on the log line.`);
  }

  function signRelease() {
    const file = files.find((item) => item.sha384 === picked);
    const who = members.find((item) => item.name === opener.trim() && item.role === "releaser");
    if (!file || !who) {
      setNote("The opener must be a releaser, and a file must be chosen.");
      return;
    }
    const keys = generateMlDsa65();
    const signature = signMlDsa65(utf8(releaseCanonical({ room, sha384: file.sha384, condition })), keys.secretKey);
    const next = [...releases.filter((item) => item.member !== who.name), { member: who.name, publicKey: toHex(keys.publicKey), signature: toHex(signature) }];
    setReleases(next);
    setNote(new Set(next.map((item) => item.member)).size >= 2 ? "Released. Two releasers signed this hash." : `${who.name} signed the release. A second releaser still has to sign.`);
  }

  function exportLog() {
    downloadText(
      "data-room-log.json",
      JSON.stringify({ schema: "qv-room@1", room, watermark, condition, files, members, log, releases, released }, null, 2),
    );
  }

  return (
    <DeskFrame
      kicker="M&A or biotech data room"
      title="M&A or biotech data room"
      lede="The file stays on the computer that added it. This desk keeps the hash, the names of who opened it, the watermark on that open, and a release that waits for two releasers."
    >
      <label className="flex flex-col gap-1 font-mono text-xs text-mist">
        Room
        <input className="rounded-md border border-line-dark bg-panel p-2 text-sm text-foam" value={room} onChange={(event) => setRoom(event.target.value)} />
      </label>
      <label className="flex flex-col gap-1 font-mono text-xs text-mist">
        Watermark
        <input className="rounded-md border border-line-dark bg-panel p-2 text-sm text-foam" value={watermark} onChange={(event) => setWatermark(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <input className="min-h-11 flex-1 rounded-md border border-line-dark bg-panel px-2 text-sm" placeholder="Person" value={member} onChange={(event) => setMember(event.target.value)} />
        <select className="min-h-11 rounded-md border border-line-dark bg-panel px-2 text-sm" value={role} onChange={(event) => setRole(event.target.value as "viewer" | "releaser")}>
          <option value="viewer">viewer</option>
          <option value="releaser">releaser</option>
        </select>
        <button
          type="button"
          className="min-h-11 rounded-md border border-[#e85d04] px-3 font-mono text-sm"
          onClick={() => {
            if (!member.trim()) return;
            setMembers((prev) => [...prev.filter((item) => item.name !== member.trim()), { name: member.trim(), role }]);
            setMember("");
          }}
        >
          Add person
        </button>
      </div>
      <ul className="font-mono text-xs text-mist">
        {members.map((item) => (
          <li key={item.name}>
            {item.name} · {item.role}
          </li>
        ))}
      </ul>
      <input type="file" aria-label="Add a file" onChange={(event) => void addFile(event.target.files)} />
      <ul className="flex flex-col gap-1 font-mono text-xs">
        {files.map((file) => (
          <li key={file.sha384}>
            <button type="button" className={picked === file.sha384 ? "text-copper" : ""} onClick={() => setPicked(file.sha384)}>
              {file.name} · {file.sha384.slice(0, 16)}…
            </button>
          </li>
        ))}
      </ul>
      <label className="flex flex-col gap-1 font-mono text-xs text-mist">
        Who is opening
        <input className="rounded-md border border-line-dark bg-panel p-2 text-sm text-foam" value={opener} onChange={(event) => setOpener(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-md bg-[#e85d04] px-4 font-mono text-sm text-[#1a0d09]" onClick={recordOpen}>
          Record the open
        </button>
        <button type="button" className="min-h-11 rounded-md border border-[#e85d04] px-4 font-mono text-sm" onClick={signRelease}>
          Sign the release
        </button>
        <button type="button" className="min-h-11 rounded-md border border-line-dark px-4 font-mono text-sm" onClick={exportLog}>
          Download the log
        </button>
      </div>
      <p className="font-mono text-sm">{released ? "Released. Two releasers signed this hash." : "Not released. Two different releasers have to sign."}</p>
      {note ? <p className="text-sm">{note}</p> : null}
      <ol className="flex flex-col gap-2 text-sm">
        {log.map((row) => (
          <li key={`${row.at}-${row.member}`} className="border border-line-dark p-2">
            {row.at} · {row.member} · {row.file}
            <span className="mt-1 block font-mono text-xs text-mist">{row.watermark}</span>
          </li>
        ))}
      </ol>
    </DeskFrame>
  );
}

function hexToBytes(hex: string) {
  const clean = hex.replace(/^0x/, "");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}
