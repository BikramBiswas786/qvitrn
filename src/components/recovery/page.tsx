import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CategoryDesks } from "@/components/recovery/desks";
import { createClaimant, createGuardianIdentity, createOwnerPack, legacyLostKey, openPackWithOwnerKey, releaseFromIdentity } from "@/lib/continuity/envelope.mjs";
import { snapshot } from "@/lib/readiness/snapshot.mjs";

type Report = Awaited<ReturnType<typeof snapshot>>;
type Identity = ReturnType<typeof createGuardianIdentity>;

function downloadJson(name: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function RecoveryPage() {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [profileNote, setProfileNote] = useState("No guardian keys yet. Generate each one, then move only the public card.");
  const [identities, setIdentities] = useState<Record<number, Identity>>({});
  const [pack, setPack] = useState<Awaited<ReturnType<typeof createOwnerPack>> | null>(null);
  const [claimant, setClaimant] = useState<ReturnType<typeof createClaimant> | null>(null);
  const [releaseText, setReleaseText] = useState("");
  const [cardsText, setCardsText] = useState("");
  const [packText, setPackText] = useState("");
  const [claimantPublicText, setClaimantPublicText] = useState("");
  const [role, setRole] = useState<Role>("guardian-1");
  const [recorded, setRecorded] = useState<{ gates?: { id: string; result: string; evidence: string }[] } | null>(null);
  const lost = legacyLostKey();
  const cards = [1, 2, 3].map((index) => identities[index]?.publicCard).filter(Boolean);

  useEffect(() => {
    fetch("/evidence/THREE-PROFILE-GATES.json", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => setRecorded(body))
      .catch(() => setRecorded(null));
  }, []);

  async function runLab() {
    setBusy(true);
    setError("");
    try {
      setReport(await snapshot());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "the lab failed closed");
    } finally {
      setBusy(false);
    }
  }

  async function sealImported() {
    setError("");
    let cards: unknown;
    try {
      cards = JSON.parse(cardsText);
    } catch {
      setError("Public cards must be one JSON array of three qv-guardian-public objects.");
      return;
    }
    const list = Array.isArray(cards) ? cards : [cards];
    const owner = await createOwnerPack("synthetic-profile-canary", list);
    if (!owner.ok) {
      setError(owner.detail ?? "owner pack failed");
      return;
    }
    setPack(owner);
    writeRole("owner", { publicPack: owner.publicPack, ownerKey: owner.ownerKey });
    const opened = openPackWithOwnerKey(owner.publicPack, owner.ownerKey);
    setProfileNote(opened.ok ? "Owner key opened the file from imported public cards. The owner key stayed in this browser. Guardian secrets were not in those cards." : opened.detail);
  }

  function saveGuardian(index: number) {
    const made = createGuardianIdentity(index);
    if (!made.ok) {
      setError(made.detail ?? "guardian key failed");
      return;
    }
    writeRole(`guardian-${index}`, { identity: made.identity, publicCard: made.publicCard });
    setIdentities((current) => ({ ...current, [index]: made }));
    setProfileNote(`Guardian ${index} public card is ready. The secret stayed in this browser under this role. Send only the public card. Same-tab generation is not a witnessed three-device ceremony.`);
  }

  async function sealToCards() {
    if (cards.length !== 3) {
      setError("Generate public cards 1, 2, and 3 first. A card from another profile can be pasted later; this button uses the three keys in this tab.");
      return;
    }
    setError("");
    const owner = await createOwnerPack("synthetic-profile-canary", cards);
    if (!owner.ok) {
      setError(owner.detail ?? "owner pack failed");
      return;
    }
    setPack(owner);
    downloadJson("public-pack.json", owner.publicPack);
    const opened = openPackWithOwnerKey(owner.publicPack, owner.ownerKey);
    setProfileNote(opened.ok ? "Owner key opened the synthetic file. Ciphertext is in the public pack. Guardian secrets are not." : opened.detail);
  }

  function makeClaimant() {
    const next = createClaimant();
    setClaimant(next);
    writeRole("claimant", next);
    setProfileNote("Claimant one-time public key is ready in this tab. A guardian releases a share to that public key only.");
  }

  function releaseStored() {
    const stored = readRole(role);
    if (!stored?.identity) {
      setError("This profile has no guardian identity yet. Generate that guardian here first.");
      return;
    }
    try {
      const importedPack = JSON.parse(packText);
      const card = JSON.parse(claimantPublicText);
      const release = releaseFromIdentity(stored.identity, importedPack, unb64(card.publicKeyB64));
      if (!release.ok) {
        setError(release.detail ?? "release failed");
        return;
      }
      writeRole(`${role}:release`, release);
      setProfileNote(`Release from ${role} is ready. It has no guardian secret. Paste two releases into the claimant profile.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "pack or claimant card was not usable");
    }
  }

  async function openPastedPack() {
    const stored = readRole("claimant");
    if (!stored?.secretKeyB64) {
      setError("Create the claimant key in this profile first.");
      return;
    }
    try {
      const importedPack = JSON.parse(packText);
      const parsed = JSON.parse(releaseText);
      const releases = Array.isArray(parsed) ? parsed : [parsed];
      const { claimantOpenFromPack } = await import("@/lib/continuity/envelope.mjs");
      const opened = await claimantOpenFromPack(importedPack, releases, unb64(stored.secretKeyB64));
      setProfileNote(opened.ok ? `Opened: ${opened.plaintext}.` : opened.detail);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "pasted pack or releases were not usable");
    }
  }

  function localRelease(index: number) {
    const identity = identities[index]?.identity;
    if (!identity || !pack?.ok || !claimant) {
      setError("Need the guardian identity, the public pack, and a claimant public key in this tab.");
      return;
    }
    const release = releaseFromIdentity(identity, pack.publicPack, unb64(claimant.publicCard.publicKeyB64));
    if (!release.ok) {
      setError(release.detail ?? "release failed");
      return;
    }
    downloadJson(`release-${index}.json`, release);
    setProfileNote(`Guardian ${index} release downloaded. Paste two release objects as a JSON array, then open. One release must fail.`);
  }

  async function openFromReleases() {
    if (!pack?.ok || !claimant) {
      setError("Seal a pack and create a claimant key in this tab first.");
      return;
    }
    try {
      const parsed = JSON.parse(releaseText);
      const releases = Array.isArray(parsed) ? parsed : [parsed];
      const { claimantOpenFromPack } = await import("@/lib/continuity/envelope.mjs");
      const opened = await claimantOpenFromPack(pack.publicPack, releases, unb64(claimant.secretKeyB64));
      setProfileNote(opened.ok ? `Opened: ${opened.plaintext}. Synthetic rehearsal. Independent devices: not proven.` : opened.detail);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "release JSON was not usable");
    }
  }

  function downloadBundle() {
    if (!report?.bundle) return;
    downloadJson("qv-key-continuity-bundle.json", report.bundle);
  }

  function downloadReport() {
    if (!report) return;
    const { bundle: _bundle, ...body } = report;
    downloadJson("readiness-report.json", { ...body, bundleIncluded: false, paidPilot: false });
  }

  return (
    <main className="mx-auto max-w-5xl px-4 pt-20 pb-16 lg:px-8 lg:pt-12">
      <p className="font-mono text-xs tracking-widest text-seal uppercase">
        Browser-run cryptographic rehearsal on synthetic data — one device until each guardian generates a key elsewhere — no customer restore
      </p>
      <h1 className="mt-2 font-serif text-4xl">Recovery readiness lab</h1>
      <p className="mt-2 max-w-2xl text-lg leading-snug">
        SIMULATED PILOT — TESTNET CREDITS ARE NOT MONEY — NO CUSTOMER. Crypto runs in this browser. The server does not receive the file, the DEK, or a guardian share.
      </p>
      <p className="mt-3 font-mono text-xs">
        Rehearsal tenant: rehearsal-testnet-local. Live provider: none. Paid pilot: no.{" "}
        <Link to="/action-guard" className="underline decoration-line underline-offset-4">
          Action Guard
        </Link>
        {" · "}
        <Link to="/evidence" className="underline decoration-line underline-offset-4">
          Evidence
        </Link>
      </p>
      <p className="mt-4 border border-line bg-surface px-3 py-2 text-sm">{lost.detail}</p>
      <CategoryDesks />
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 border border-ink bg-ink px-3 font-mono text-xs text-paper disabled:opacity-40" disabled={busy} onClick={runLab}>
          {busy ? "Running local crypto…" : "Run the synthetic recovery"}
        </button>
        <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" disabled={!report} onClick={downloadBundle}>
          Download offline bundle
        </button>
        <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" disabled={!report} onClick={downloadReport}>
          Download this run's report
        </button>
        <button
          type="button"
          className="min-h-11 border border-line px-3 font-mono text-xs"
          onClick={() => {
            if (!window.confirm("This deletes only the lab result in this tab. It does not touch wallet keys or vault files.")) return;
            setReport(null);
            setIdentities({});
            setPack(null);
            setClaimant(null);
            setCardsText("");
            setError("");
            clearRoles();
            setProfileNote("Lab state in this tab was cleared. Role keys stored for this demo were cleared too.");
          }}
        >
          Reset lab state
        </button>
      </div>
      {error && <p className="mt-3 font-mono text-xs text-seal">{error}</p>}
      <section className="mt-6 border border-ink p-4">
        <h2 className="font-serif text-2xl">Separate key generation</h2>
        <p className="mt-2 text-sm">
          Each guardian button creates that guardian's ML-KEM key in this tab and downloads a public card plus an identity file. The owner seals a synthetic file to the three public cards only. Two guardian releases open it. One does not. Doing every step in this tab is still one process. The recorded three-process ceremony is a separate run.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {[1, 2, 3].map((index) => (
            <button key={index} type="button" data-testid={`generate-guardian-${index}`} className="min-h-11 border border-ink px-3 font-mono text-xs" onClick={() => saveGuardian(index)}>
              {identities[index] ? `Guardian ${index} ready` : `Generate guardian ${index}`}
            </button>
          ))}
          <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={sealToCards}>
            Seal to these public cards
          </button>
          <button type="button" data-testid="new-claimant" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={makeClaimant}>
            New claimant key
          </button>
          <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" disabled={!pack || !claimant} onClick={() => localRelease(1)}>
            Release guardian 1
          </button>
          <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" disabled={!pack || !claimant} onClick={() => localRelease(2)}>
            Release guardian 2
          </button>
          <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={openFromReleases}>
            Open from pasted releases
          </button>
        </div>
        <label className="mt-3 block font-mono text-xs text-muted" htmlFor="releases">
          Two release JSON objects, as an array
        </label>
        <textarea id="releases" data-testid="releases" className="mt-1 min-h-24 w-full border border-line bg-paper p-2 font-mono text-xs" value={releaseText} onChange={(event) => setReleaseText(event.target.value)} />
        <p className="mt-2 text-sm" role="status" data-testid="profile-note">
          {profileNote}
        </p>
      </section>
      <section className="mt-6 border border-ink p-4">
        <h2 className="font-serif text-2xl">Three-profile handoff</h2>
        <p className="mt-2 text-sm" data-testid="recorded-ceremony">
          {recorded?.gates?.find((gate) => gate.id === "multi-device-ceremony")
            ? `Recorded three-process ceremony · ${recorded.gates.find((gate) => gate.id === "multi-device-ceremony")?.result}. ${recorded.gates.find((gate) => gate.id === "multi-device-ceremony")?.evidence}`
            : "Recorded three-process ceremony · not loaded"}
        </p>
        <p className="mt-2 text-sm">
          Open this page in separate browser profiles. Each guardian generates a key and sends only the public card. The owner pastes the three cards and keeps the owner key. Two guardians release to the claimant's public key. One release must fail. This rehearsal is not a paid pilot and not an audit.
        </p>
        <div className="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="Rehearsal role">
          {ROLES.map((item) => (
            <button key={item} type="button" data-testid={`role-${item}`} className={`min-h-11 border px-3 font-mono text-xs ${role === item ? "border-ink bg-ink text-paper" : "border-line"}`} onClick={() => setRole(item)}>
              {item}
            </button>
          ))}
        </div>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
          <li>On each guardian profile, generate that guardian. Keep the secret. Move only the public JSON.</li>
          <li>On the owner profile, paste the three public cards and seal. Move only public-pack.json.</li>
          <li>On the claimant profile, create a claimant key and move only the public card.</li>
          <li>On two guardian profiles, paste the pack and the claimant public key, then download a release.</li>
          <li>On the claimant profile, paste two releases and open. One release must fail.</li>
        </ol>
        <label className="mt-3 block font-mono text-xs text-muted" htmlFor="cards">
          Owner: three guardian public cards as a JSON array
        </label>
        <textarea id="cards" data-testid="public-cards" className="mt-1 min-h-24 w-full border border-line bg-paper p-2 font-mono text-xs" value={cardsText} onChange={(event) => setCardsText(event.target.value)} />
        <button type="button" data-testid="seal-imported" className="mt-2 min-h-11 border border-ink px-3 font-mono text-xs" onClick={sealImported}>
          Seal imported public cards
        </button>
        <label className="mt-3 block font-mono text-xs text-muted" htmlFor="pack">
          Guardian or claimant: public pack JSON
        </label>
        <textarea id="pack" data-testid="pack-json" className="mt-1 min-h-24 w-full border border-line bg-paper p-2 font-mono text-xs" value={packText} onChange={(event) => setPackText(event.target.value)} />
        <label className="mt-3 block font-mono text-xs text-muted" htmlFor="claimant-public">
          Guardian: claimant public card
        </label>
        <textarea id="claimant-public" data-testid="claimant-public" className="mt-1 min-h-16 w-full border border-line bg-paper p-2 font-mono text-xs" value={claimantPublicText} onChange={(event) => setClaimantPublicText(event.target.value)} />
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" data-testid="release-stored" className="min-h-11 border border-ink px-3 font-mono text-xs" onClick={releaseStored}>
            Release this profile's share
          </button>
          <button type="button" data-testid="open-pasted" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={openPastedPack}>
            Open pasted pack
          </button>
        </div>
        <p className="mt-3 text-sm text-muted">Active role: {role}. A note you type here cannot mark a human three-device ceremony passed.</p>
      </section>
      {report && (
        <section className="mt-6">
          <h2 className="font-serif text-2xl">This run</h2>
          <p className="mt-2 font-mono text-xs text-muted">
            {report.passed} passed, {report.failed} failed. Runner: {report.runner}. Network used: no. Independent devices proven: no. Paid pilot: no.
          </p>
          <ul className="mt-3 divide-y divide-line border border-line">
            {report.steps.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2 font-mono text-xs">
                <span>{item.id}</span>
                <span>
                  {item.actual} · {item.ok ? "pass" : "fail"}
                </span>
              </li>
            ))}
          </ul>
          <ul className="mt-4 divide-y divide-line border border-line">
            {report.gates.map((gate) => (
              <li key={gate.id} className="px-3 py-2">
                <span className="font-mono text-xs">
                  {gate.id} · {gate.result}
                </span>
                <span className="mt-1 block text-sm text-muted">{gate.evidence}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-muted">
            What leaves this browser: the page assets, and a file only if you download one. This crypto does not call a Q-VITRN API. Offline check, with the site closed: node src/lib/continuity/verify-bundle.mjs qv-key-continuity-bundle.json
          </p>
        </section>
      )}
    </main>
  );
}

type Role = "guardian-1" | "guardian-2" | "guardian-3" | "owner" | "claimant";
const ROLES: Role[] = ["guardian-1", "guardian-2", "guardian-3", "owner", "claimant"];

function readRole(role: string) {
  try {
    const raw = localStorage.getItem(`qv-rehearsal:v1:${role}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeRole(role: string, value: unknown) {
  try {
    localStorage.setItem(`qv-rehearsal:v1:${role}`, JSON.stringify(value));
  } catch {
    /* private mode: the download is the copy */
  }
}

function clearRoles() {
  try {
    for (const role of ROLES) localStorage.removeItem(`qv-rehearsal:v1:${role}`);
  } catch {
    /* nothing stored */
  }
}

function unb64(value: string) {
  const text = atob(value);
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) bytes[index] = text.charCodeAt(index);
  return bytes;
}
