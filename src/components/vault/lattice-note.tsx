import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { openNote, recoverNote, sealNote } from "@/lib/continuity/lattice.mjs";
import { openGroups, sealGroups } from "@/lib/continuity/groupstore.mjs";
import { forgetGroupRecord, hasGroupStore, loadGroupRecord, saveGroupRecord } from "@/lib/qvitrn/group-idb";

type Sealed = {
  vault: { type: string; hybridAesKey: boolean; note: string; pack: unknown };
  holder: { type: string; secretKeyB64: string; publicKeyB64: string; warning: string } | null;
  members: { groupId: string; groupIndex: number; memberIndex: number; publicKeyB64: string; secretKeyB64: string; type: string }[];
  trust: unknown;
};

function takeSealed(value: ReturnType<typeof sealNote>): Sealed | null {
  if (!value.ok || !("vault" in value) || !value.vault || !value.holder || !value.members || !("trust" in value) || !value.trust) return null;
  return { vault: value.vault, holder: value.holder, members: value.members, trust: value.trust };
}

function openedText(result: { ok: boolean }) {
  if (result.ok && "plaintext" in result && typeof result.plaintext === "string") return result.plaintext;
  return "";
}

function downloadJson(name: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function LatticeNote() {
  const [text, setText] = useState("Synthetic note. Not a customer file.");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("This seals a qv-vault@4 file. It does not read or rewrite a .qvault.");
  const [sealed, setSealed] = useState<Sealed | null>(null);
  const [opened, setOpened] = useState("");
  const [pass, setPass] = useState("");
  const [stored, setStored] = useState(false);
  const [keepNote, setKeepNote] = useState("Recovery groups live in this tab until you keep them.");

  useEffect(() => {
    if (!hasGroupStore()) return;
    loadGroupRecord()
      .then((record) => {
        if (record) {
          setStored(true);
          setKeepNote("A sealed recovery-group record is on this device. Enter its passphrase to unlock the groups.");
        }
      })
      .catch(() => setKeepNote("This browser has no IndexedDB here, so groups stay in this tab."));
  }, []);

  async function keepGroups() {
    if (!sealed) return;
    setBusy(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      const made = sealGroups({ vault: sealed.vault, members: sealed.members, trust: sealed.trust }, pass);
      if (!made.ok) {
        setKeepNote(made.detail);
        return;
      }
      await saveGroupRecord(made.record);
      setStored(true);
      setKeepNote("Kept on this device, sealed under your passphrase. The record holds no member secret, no holder key, and no note text.");
    } catch (cause) {
      setKeepNote(cause instanceof Error ? cause.message : "could not keep the groups");
    } finally {
      setBusy(false);
    }
  }

  async function unlockGroups() {
    setBusy(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      const record = await loadGroupRecord();
      if (!record) {
        setStored(false);
        setKeepNote("No sealed record on this device.");
        return;
      }
      const back = openGroups(record, pass);
      if (!back.ok) {
        setKeepNote(`Unlock refused. ${back.detail}`);
        return;
      }
      setSealed({ vault: back.groups.vault, members: back.groups.members, trust: back.groups.trust, holder: null });
      setOpened("");
      setKeepNote("Recovery groups unlocked from this device. The holder key was never stored, so open with the groups below.");
    } catch (cause) {
      setKeepNote(cause instanceof Error ? cause.message : "unlock failed");
    } finally {
      setBusy(false);
    }
  }

  async function forgetGroups() {
    try {
      await forgetGroupRecord();
      setStored(false);
      setKeepNote("Sealed record removed from this device.");
    } catch (cause) {
      setKeepNote(cause instanceof Error ? cause.message : "could not remove the record");
    }
  }

  async function seal() {
    setBusy(true);
    setOpened("");
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      const next = takeSealed(sealNote(text));
      if (!next) {
        setNote("seal failed");
        setSealed(null);
        return;
      }
      setSealed(next);
      const holder = openNote(next.vault, next.holder, next.trust);
      const plain = openedText(holder);
      setOpened(plain);
      setNote(plain ? "Holder key opened the same bytes. This file is not a .qvault and hybridAesKey is false." : "detail" in holder && typeof holder.detail === "string" ? holder.detail : "holder key did not open");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "seal failed");
    } finally {
      setBusy(false);
    }
  }

  function recover(selection: { groupId: string; memberIndex: number }[], label: string) {
    if (!sealed) return;
    const result = recoverNote(sealed.vault, sealed.members, selection, sealed.trust);
    const plain = openedText(result);
    if (plain) {
      setNote(`${label}: ${plain}`);
      setOpened(plain);
      return;
    }
    setNote(`${label} refused. ${"detail" in result && typeof result.detail === "string" ? result.detail : "failed closed"}`);
  }

  return (
    <section className="flex flex-col gap-3 border border-ink p-4" data-testid="lattice-note">
      <p className="font-mono text-xs tracking-widest text-seal uppercase">qv-vault@4 · synthetic · not vault@2</p>
      <h2 className="font-serif text-2xl">Lattice note</h2>
      <p className="text-sm">
        AES-256-GCM seals this note. The key wrap is ML-KEM-1024, P-384, and X25519 together, then HKDF-SHA-384. That is not the vault@2 SHA-256 combiner above, and this section does not open an old .qvault.
      </p>
      <p className="text-sm text-muted">
        Recovery is two of three groups: one device, two custodians, or the offline shard. A bad share fails the SHA-384 binding under the category-5 signatures before combine. Those signatures are checked against a trust root this file does not carry. Feldman is secp256k1 and owner-dealt, so that check is not post-quantum, but the file key now comes from a second shared secret with no published point: solving every public point still leaves the note shut.{" "}
        <Link to="/recovery" className="underline">
          Recovery lab
        </Link>
      </p>
      <label className="block font-mono text-xs text-muted" htmlFor="vault-note">
        Note to seal
      </label>
      <textarea id="vault-note" data-testid="vault-note" className="min-h-28 w-full border border-line bg-paper p-2 text-sm" value={text} onChange={(event) => setText(event.target.value)} />
      <div className="flex flex-wrap gap-2">
        <button type="button" data-testid="seal-note" className="min-h-11 border border-ink bg-ink px-3 font-mono text-xs text-paper disabled:opacity-40" disabled={busy || text.trim().length < 1} onClick={seal}>
          {busy ? "Sealing…" : "Seal this note"}
        </button>
        <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" disabled={!sealed} onClick={() => sealed && downloadJson("note.qvault.json", sealed.vault)}>
          Download lattice file
        </button>
        <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" disabled={!sealed?.holder} onClick={() => sealed?.holder && downloadJson("holder-key.json", sealed.holder)}>
          Download holder key
        </button>
      </div>
      <p className="border border-line bg-surface px-3 py-2 text-sm" role="status" data-testid="vault-status">
        {note}
      </p>
      <div className="flex flex-col gap-2 border border-line p-3" data-testid="group-keep">
        <label className="font-mono text-xs text-muted" htmlFor="group-pass">
          Passphrase for keeping recovery groups on this device (10+ characters, not stored)
        </label>
        <input id="group-pass" data-testid="group-pass" type="password" autoComplete="new-password" className="min-h-11 border border-line bg-paper px-2 text-sm" value={pass} onChange={(event) => setPass(event.target.value)} />
        <div className="flex flex-wrap gap-2">
          <button type="button" data-testid="group-keep-run" className="min-h-11 border border-ink px-3 font-mono text-xs disabled:opacity-40" disabled={busy || !sealed || pass.length < 10} onClick={keepGroups}>
            Keep groups on this device (sealed)
          </button>
          <button type="button" data-testid="group-unlock" className="min-h-11 border border-line px-3 font-mono text-xs disabled:opacity-40" disabled={busy || !stored || pass.length < 10} onClick={unlockGroups}>
            Unlock kept groups
          </button>
          <button type="button" data-testid="group-forget" className="min-h-11 border border-line px-3 font-mono text-xs disabled:opacity-40" disabled={busy || !stored} onClick={forgetGroups}>
            Remove kept groups
          </button>
        </div>
        <p className="text-sm" role="status" data-testid="group-keep-status">
          {keepNote}
        </p>
      </div>
      {opened ? (
        <p className="font-mono text-xs" data-testid="vault-opened">
          Opened: {opened}
        </p>
      ) : null}
      {sealed ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" data-testid="recover-pair" className="min-h-11 border border-ink px-3 font-mono text-xs" onClick={() => recover([{ groupId: "devices", memberIndex: 1 }, { groupId: "custodians", memberIndex: 1 }, { groupId: "custodians", memberIndex: 2 }], "Devices + two custodians")}>
            Open with devices + two custodians
          </button>
          <button type="button" data-testid="recover-one" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={() => recover([{ groupId: "devices", memberIndex: 1 }], "One group")}>
            Try one group only
          </button>
        </div>
      ) : null}
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
        <li>Both package signatures are ML-DSA-87 and SLH-DSA-SHA2-256f, category 5, one process.</li>
        <li>Not distributed key generation. Not an audit. Not a mailbox or a seed phrase. hybridAesKey is false.</li>
        <li>Member secrets on this tab can open the note without the holder key. Leaving the page drops them unless you keep them: the kept record is sealed with scrypt and AES-256-GCM under your passphrase in this browser's IndexedDB, and holds no member secret, holder key, or note text in the clear.</li>
      </ul>
    </section>
  );
}
