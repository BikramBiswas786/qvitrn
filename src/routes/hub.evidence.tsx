import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { DeskFrame } from "@/components/hub/frame";
import { DeskGuide } from "@/components/hub/guide";
import { EvidenceVerdict } from "@/components/hub/verdict";
import { checkHubAnchor } from "@/lib/qvitrn/fns";
import { fromHex } from "@/lib/qvitrn/bytes";
import { sha384Hex } from "@/lib/qvitrn/hash";
import { canonicalJobBytes, type Job } from "@/lib/qvitrn/job";
import { verifyMlDsa65 } from "@/lib/qvitrn/mldsa";
import { commitmentOf, rosterDocument } from "@/lib/qvitrn/anchor";
import { evaluateEvidence, type Deps, type Verdict } from "@/lib/hub/evidence.mjs";

export const Route = createFileRoute("/hub/evidence")({
  component: EvidenceDesk,
});

// The desk runs the repo's own primitives: ML-DSA-65 verify, the canonical job bytes, and the
// anchor key commitment commitmentOf(rosterDocument(publicKey)) that the topic write uses.
const deps: Deps = {
  verify: (signatureHex, message, publicKeyHex) => {
    try {
      return verifyMlDsa65(fromHex(signatureHex), message, fromHex(publicKeyHex));
    } catch {
      return false;
    }
  },
  jobBytes: (job) => canonicalJobBytes(job as Job),
  pkCommitment: (publicKey) => commitmentOf(rosterDocument(publicKey)),
};

const READY: Verdict = {
  tone: "idle",
  label: "Ready",
  cause: "idle",
  sentence: "Drop the receipt, then the file.",
  detail: "",
  next: null,
  rows: { signature: "Not checked", file: "Not checked", log: "Not checked" },
  fingerprints: [],
  warning: "",
  needFile: false,
  proof: null,
};

function EvidenceDesk() {
  const lookup = useServerFn(checkHubAnchor);
  const navigate = useNavigate();
  const [raw, setRaw] = useState("");
  const [file, setFile] = useState<{ sha384: string; text: string } | null>(null);
  const [verdict, setVerdict] = useState<Verdict>(READY);
  const region = useRef<HTMLDivElement>(null);
  const receiptBox = useRef<HTMLTextAreaElement>(null);
  const fileBox = useRef<HTMLInputElement>(null);

  async function run(text: string, dropped: { sha384: string; text: string } | null, focus: boolean) {
    const result = await evaluateEvidence({ raw: text, file: dropped, lookup: (query) => lookup({ data: query }), deps });
    setVerdict(result);
    if (focus) region.current?.focus();
  }

  async function readReceipt(text: string) {
    setRaw(text);
    setFile(null);
    if (fileBox.current) fileBox.current.value = "";
    await run(text, null, false);
  }

  async function checkFile(list: FileList | null) {
    const picked = list?.[0];
    if (!picked || !raw) {
      setVerdict(READY);
      return;
    }
    const bytes = new Uint8Array(await picked.arrayBuffer());
    const dropped = { sha384: sha384Hex(bytes), text: await picked.text() };
    setFile(dropped);
    await run(raw, dropped, true);
  }

  function next(kind: NonNullable<Verdict["next"]>["kind"]) {
    if (kind === "again") void run(raw, file, true);
    else if (kind === "file") fileBox.current?.focus();
    else if (kind === "receipt") receiptBox.current?.focus();
    else void navigate({ to: "/hub/counsel" });
  }

  return (
    <DeskFrame
      kicker="Evidence desk"
      title="Evidence desk"
      lede="Drop the receipt, then the file. One verdict, with its cause. A pass means the file matches a fingerprint signed by a key that the test network recorded; it doesn't confirm who holds that key."
    >
      <DeskGuide steps={[
        "Paste the receipt from the fingerprint, readiness, or two-key desk.",
        "Drop the same file. It is hashed in this browser.",
        "Read the verdict. A pass needs a valid signature, the same hash, and a sequence on the topic.",
        "No wallet is needed. This desk does not write.",
      ]} />
      <label className="flex flex-col gap-1 font-mono text-xs text-mist">
        Receipt
        <textarea
          ref={receiptBox}
          className="min-h-36 w-full rounded-md border border-line-dark bg-panel p-3 font-mono text-sm text-foam"
          placeholder="Paste the receipt JSON"
          aria-label="Receipt"
          onChange={(event) => void readReceipt(event.target.value)}
        />
      </label>
      {verdict.needFile ? (
        <input ref={fileBox} className="block" type="file" aria-label="File to check" onChange={(event) => void checkFile(event.target.files)} />
      ) : null}
      <EvidenceVerdict ref={region} verdict={verdict} onNext={next} />
    </DeskFrame>
  );
}
