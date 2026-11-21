import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CategoryDesks } from "@/components/recovery/desks";
import { applySpentLog, authorizeFromOwner, createClaimant, createGuardianIdentity, createOwnerPack, legacyLostKey, openPackWithOwnerKey, releaseFromIdentity, revokeGuardianAndReshare, settleRecovery, spentLogFromReleases, verifyBundle } from "@/lib/continuity/envelope.mjs";
import { snapshot } from "@/lib/readiness/snapshot.mjs";
import { ModelPanel } from "@/components/models/model-panel";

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

type HeldPack = {
  ok: true;
  publicPack: { envelope?: { envelopeDigest?: string; vaultId?: string; epoch?: number } };
  ownerKey: unknown;
  ownerSigning: unknown;
  epochPad?: { padB64?: string; vaultId?: string; epoch?: number; type?: string; note?: string };
  trust?: { root: unknown; ownerFingerprint: string };
};

function signerNote(assurance?: string) {
  return assurance === "pinned"
    ? "Signer check: the envelope keys are pinned in a trust root the pack does not carry."
    : "Signer check: self-consistent only. The envelope keys came with the pack, and no pinned record was checked.";
}

/** `models` shows the Classic/New/Both/Hybrid panel. Classic and Hybrid read the Hedera mirror, so only the Hedera face shows it. */
export function RecoveryPage({ models = true }: { models?: boolean } = {}) {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [profileNote, setProfileNote] = useState("No guardian keys yet. Generate each one, then move only the public card.");
  const [identities, setIdentities] = useState<Record<number, Identity>>({});
  const [pack, setPack] = useState<HeldPack | null>(null);
  const [claimant, setClaimant] = useState<ReturnType<typeof createClaimant> | null>(null);
  const [releaseText, setReleaseText] = useState("");
  const [cardsText, setCardsText] = useState("");
  const [packText, setPackText] = useState("");
  const [claimantPublicText, setClaimantPublicText] = useState("");
  const [authText, setAuthText] = useState("");
  const [spentLogText, setSpentLogText] = useState("");
  const [padText, setPadText] = useState("");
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
    setPack({ ok: true, publicPack: owner.publicPack, ownerKey: owner.ownerKey, ownerSigning: owner.ownerSigning, epochPad: owner.epochPad, trust: owner.trust });
    writeRole("owner", { publicPack: owner.publicPack, ownerKey: owner.ownerKey, ownerSigning: owner.ownerSigning, trust: owner.trust });
    rememberShares(owner.padShares);
    rememberBeacon(owner.beaconShares);
    rememberWitness(owner.witnessShares);
    const opened = openPackWithOwnerKey(owner.publicPack, owner.ownerKey, undefined, owner.trust);
    setProfileNote(opened.ok ? `Owner key opened the file from imported public cards. Three pad shares were stored apart from the public pack. One share does not open a copied envelope. ${signerNote(opened.assurance)}` : opened.detail);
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
    setPack({ ok: true, publicPack: owner.publicPack, ownerKey: owner.ownerKey, ownerSigning: owner.ownerSigning, epochPad: owner.epochPad, trust: owner.trust });
    writeRole("owner", { publicPack: owner.publicPack, ownerKey: owner.ownerKey, ownerSigning: owner.ownerSigning, trust: owner.trust });
    rememberShares(owner.padShares);
    rememberBeacon(owner.beaconShares);
    rememberWitness(owner.witnessShares);
    downloadJson("public-pack.json", owner.publicPack);
    const opened = openPackWithOwnerKey(owner.publicPack, owner.ownerKey, undefined, owner.trust);
    setProfileNote(opened.ok ? `Owner key opened the synthetic file. public-pack.json has no pad and no beacon. Pad shares and beacon shares were downloaded. The pad file alone does not open a copied envelope. ${signerNote(opened.assurance)}` : opened.detail);
  }

  function makeClaimant() {
    const next = createClaimant();
    setClaimant(next);
    writeRole("claimant", next);
    setProfileNote("Claimant one-time public key is ready in this tab. The owner must sign an authorization for this exact key before a guardian will release.");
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
      const auth = JSON.parse(authText);
      const release = releaseFromIdentity(stored.identity, importedPack, unb64(card.publicKeyB64 || card.publicCard?.publicKeyB64), auth);
      if (!release.ok) {
        setError("detail" in release && release.detail ? release.detail : "release failed");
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
      const opened = await claimantOpenFromPack(importedPack, releases, unb64(stored.secretKeyB64), successorFor(importedPack), padFor(importedPack?.envelope), beaconFor(importedPack?.envelope), witnessFor(importedPack?.envelope), readRole("owner")?.trust ?? undefined);
      const openedText = opened as { ok: boolean; plaintext?: string; detail?: string; assurance?: string };
      setProfileNote(openedText.ok ? `Opened: ${openedText.plaintext}. ${signerNote(openedText.assurance)}` : (openedText.detail ?? "open failed"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "pasted pack or releases were not usable");
    }
  }

  function localRelease(index: number) {
    const identity = identities[index]?.identity;
    if (!identity || !pack?.ok || !pack.ownerSigning || !claimant) {
      setError("Need the guardian identity, the public pack, the owner signing key, and a claimant public key in this tab.");
      return;
    }
    const auth = authorizeFromOwner(pack.ownerSigning, pack.publicPack, unb64(claimant.publicCard.publicKeyB64));
    if (!auth.ok || !auth.auth) {
      setError(auth.detail ?? "authorization failed");
      return;
    }
    const release = releaseFromIdentity(identity, pack.publicPack, unb64(claimant.publicCard.publicKeyB64), auth.auth);
    if (!release.ok) {
      setError("detail" in release && release.detail ? release.detail : "release failed");
      return;
    }
    downloadJson(`release-${index}.json`, release);
    setProfileNote(`Guardian ${index} release downloaded. Paste two release objects as a JSON array, then open. One release must fail.`);
  }

  function authorizeShownClaimant() {
    const signing = pack?.ok ? pack.ownerSigning : readRole("owner")?.ownerSigning;
    const publicPack = pack?.ok ? pack.publicPack : readRole("owner")?.publicPack;
    if (!signing || !publicPack) {
      setError("Seal a pack in this profile first. The signing key stays here and is not in the public pack.");
      return;
    }
    try {
      const raw = claimant?.publicCard?.publicKeyB64
        ? claimant.publicCard.publicKeyB64
        : (() => {
            const card = JSON.parse(claimantPublicText);
            return card.publicKeyB64 || card.publicCard?.publicKeyB64;
          })();
      if (!raw) {
        setError("Create a claimant key in this tab, or paste the claimant public card.");
        return;
      }
      const auth = authorizeFromOwner(signing, publicPack, unb64(raw));
      if (!auth.ok || !auth.auth) {
        setError(auth.detail ?? "authorization failed");
        return;
      }
      downloadJson("claimant-auth.json", auth.auth);
      setAuthText(JSON.stringify(auth.auth, null, 2));
      setProfileNote("Claimant authorization downloaded. It names one public key, this epoch, and this file digest. It has no share and no signing secret. A different key cannot use it.");
    } catch {
      setError("Claimant public card was not usable.");
    }
  }

  async function reshareGuardian3() {
    const stored = readRole("owner");
    const publicPack = pack?.ok ? pack.publicPack : stored?.publicPack;
    const ownerKey = pack?.ok ? pack.ownerKey : stored?.ownerKey;
    const ownerSigning = pack?.ok ? pack.ownerSigning : stored?.ownerSigning;
    const trust = pack?.ok ? pack.trust : stored?.trust;
    if (!publicPack || !ownerKey || !ownerSigning) {
      setError("Reshare needs the owner key and the owner signing key in this profile.");
      return;
    }
    const replacement = createGuardianIdentity(3);
    if (!replacement.ok) {
      setError(replacement.detail ?? "replacement key failed");
      return;
    }
    const result = await revokeGuardianAndReshare(publicPack, ownerKey, ownerSigning, replacement.publicCard);
    if (!result.ok || !result.publicPack) {
      setError(result.detail ?? "reshare failed");
      return;
    }
    setPack({ ok: true, publicPack: result.publicPack, ownerKey, ownerSigning, epochPad: result.epochPad, trust });
    writeRole("owner", { publicPack: result.publicPack, ownerKey, ownerSigning, trust });
    writeRole("guardian-3", { identity: replacement.identity, publicCard: replacement.publicCard });
    rememberShares(result.padShares);
    rememberBeacon(result.beaconShares);
    rememberWitness(result.witnessShares);
    downloadJson("public-pack.json", result.publicPack);
    downloadJson("guardian-3-replacement-identity.json", replacement.identity);
    setIdentities((current) => ({ ...current, 3: replacement }));
    setProfileNote(`${result.detail} Old releases stay on the previous epoch and do not open.`);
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
      const opened = await claimantOpenFromPack(pack.publicPack, releases, unb64(claimant.secretKeyB64), successorFor(pack.publicPack), padFor(pack.publicPack?.envelope), beaconFor(pack.publicPack?.envelope), witnessFor(pack.publicPack?.envelope), pack.trust);
      const openedText = opened as { ok: boolean; plaintext?: string; detail?: string; assurance?: string };
      setProfileNote(openedText.ok ? `Opened: ${openedText.plaintext}. Synthetic rehearsal. Independent devices: not proven. ${signerNote(openedText.assurance)}` : (openedText.detail ?? "open failed"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "release JSON was not usable");
    }
  }

  async function settleFromReleases() {
    const storedClaimant = claimant ?? readRole("claimant");
    const publicPack = pack?.ok
      ? pack.publicPack
      : (() => {
          try {
            return JSON.parse(packText);
          } catch {
            return null;
          }
        })();
    if (!storedClaimant?.secretKeyB64 || !publicPack) {
      setError("Settlement needs the claimant secret and the public pack in this profile.");
      return;
    }
    try {
      const parsed = JSON.parse(releaseText);
      const releases = Array.isArray(parsed) ? parsed : [parsed];
      const settled = await settleRecovery(publicPack, releases, unb64(storedClaimant.secretKeyB64), padFor(publicPack.envelope), beaconFor(publicPack.envelope));
      if (!settled.ok || !("receipt" in settled) || !settled.publicPack || !settled.ownerKey || !settled.ownerSigning || !settled.receipt) {
        setError(settled.detail ?? "settlement failed");
        return;
      }
      const ownerTrust = pack?.trust;
      const signer = ownerTrust ? verifyBundle({ envelope: settled.publicPack.envelope }, ownerTrust) : null;
      setPack({ ok: true, publicPack: settled.publicPack, ownerKey: settled.ownerKey, ownerSigning: settled.ownerSigning, epochPad: settled.epochPad, trust: ownerTrust });
      writeRole("owner", { publicPack: settled.publicPack, ownerKey: settled.ownerKey, ownerSigning: settled.ownerSigning });
      writeRole("successor", settled.publicPack);
      rememberShares(settled.padShares);
      rememberBeacon(settled.beaconShares);
      rememberWitness(settled.witnessShares);
      downloadJson("settled-public-pack.json", settled.publicPack);
      downloadJson("new-holder-key.json", settled.ownerKey);
      downloadJson("recovery-receipt.json", settled.receipt);
      const logged = spentLogFromReleases(releases);
      if (logged.ok) downloadJson("spent-log.json", logged.log);
      setProfileNote(`${settled.detail} The stored pad shares were replaced. Two saved shares from the old epoch still open that old envelope. One does not. ${signer?.ok ? `Signer check: ${signer.detail}.` : "The settled pack is signed by the successor keys the previous signer named and sealed under the file key; with the owner's trust root its signer check is pinned through a signed handover."}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "settlement input was not usable");
    }
  }

  function downloadSpentLog() {
    try {
      const parsed = JSON.parse(releaseText);
      const releases = Array.isArray(parsed) ? parsed : [parsed];
      const logged = spentLogFromReleases(releases);
      if (!logged.ok || !logged.log) {
        setError(logged.detail ?? "no spent log");
        return;
      }
      setSpentLogText(JSON.stringify(logged.log, null, 2));
      downloadJson("spent-log.json", logged.log);
      setProfileNote("Spent log downloaded. It has nonces, not shares. A guardian who imports it will not issue that nonce again. A guardian who skips it still can.");
    } catch {
      setError("Release JSON was not usable.");
    }
  }

  function importSpentLog() {
    const stored = readRole(role);
    if (!stored?.identity) {
      setError("Import the log on the guardian profile that holds that guardian's identity.");
      return;
    }
    try {
      const log = JSON.parse(spentLogText);
      const applied = applySpentLog(stored.identity, log);
      if (!applied.ok) {
        setError(applied.detail ?? "spent log was not usable");
        return;
      }
      writeRole(role, stored);
      setProfileNote(applied.detail);
    } catch {
      setError("Spent log was not JSON.");
    }
  }

  function importClaimantKey() {
    setError("");
    try {
      const parsed = JSON.parse(claimantPublicText);
      if (parsed?.type === "qv-guardian-identity@1" || parsed?.identity?.type === "qv-guardian-identity@1") {
        setError("That file is a guardian identity. It stays on the guardian profile.");
        return;
      }
      if (!parsed?.secretKeyB64 || !parsed?.publicCard?.publicKeyB64) {
        setError("This profile needs the claimant key file: the one-time public card and its secret.");
        return;
      }
      const next = { publicCard: parsed.publicCard, secretKeyB64: parsed.secretKeyB64 };
      writeRole("claimant", next);
      setClaimant(next);
      setRole("claimant");
      setProfileNote("Claimant key imported into this profile. No guardian secret was stored.");
    } catch {
      setError("Claimant key file was not JSON.");
    }
  }

  function downloadBundle() {
    if (!report?.bundle) return;
    downloadJson("qv-key-continuity-bundle.json", report.bundle);
  }

  function downloadTrustRoot() {
    if (!report?.bundleTrustRoot) return;
    downloadJson("trust-root.json", report.bundleTrustRoot);
  }

  function downloadReport() {
    if (!report) return;
    const { bundle: _bundle, ...body } = report;
    downloadJson("readiness-report.json", { ...body, bundleIncluded: false, paidPilot: false });
  }

  return (
    <main className="mx-auto max-w-5xl px-4 pt-8 pb-16 lg:px-8" data-page="recovery-lab">
      <p className="font-mono text-xs tracking-widest text-seal uppercase">
        Browser-run cryptographic rehearsal on synthetic data — one device until each guardian generates a key elsewhere — no customer restore
      </p>
      <h1 className="mt-2 font-serif text-4xl">Lose a key, not your records: rehearse recovery before you need it.</h1>
      <p className="mt-2 max-w-2xl text-lg leading-snug">
        Run a full guardian recovery end to end and walk away with a report. All crypto runs in this browser: the server never receives the file, the DEK, or a guardian share.
        Generated keys and role notes can be stored in this browser. You can download the report, the public pack, and the trust root. This rehearsal does not recover a wallet seed and does not move funds.
      </p>
      {models ? <ModelPanel where="recovery" /> : null}
      <p className="mt-2 max-w-2xl font-mono text-xs">SIMULATED PILOT — TESTNET CREDITS ARE NOT MONEY — NO CUSTOMER.</p>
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
      <CategoryDesks hedera={models} />
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 border border-ink bg-ink px-3 font-mono text-xs text-paper disabled:opacity-40" disabled={busy} onClick={runLab}>
          {busy ? "Running local crypto…" : "Run the synthetic recovery"}
        </button>
        <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" disabled={!report} onClick={downloadBundle}>
          Download offline bundle
        </button>
        <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" disabled={!report?.bundleTrustRoot} onClick={downloadTrustRoot}>
          Download signer trust root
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
          Each guardian button creates that guardian's ML-KEM key in this tab and downloads a public card plus an identity file. The owner signs one claimant public key, the epoch, and the file digest. A guardian will not wrap a share to a bare key. Revoking guardian 3 deals a new root at the next epoch and replaces the pad shares. Old releases do not open that epoch. Settlement writes a new holder key that refuses the earlier epoch, three new pad shares, and a receipt. The previous owner-key file still opens the old envelope. Two saved pad shares, or a saved full pad, still do too. The spent log is unsigned and cooperative. Doing every step in this tab is still one process. The three-process deal is a node test, not this tab. This is not a witnessed room and not an audit. The older lattice desk above is a different file and does not open this pack.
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
          <button type="button" data-testid="authorize-claimant" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={authorizeShownClaimant}>
            Authorize this claimant
          </button>
          <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" disabled={!pack || !claimant} onClick={() => localRelease(1)}>
            Release guardian 1
          </button>
          <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" disabled={!pack || !claimant} onClick={() => localRelease(2)}>
            Release guardian 2
          </button>
          <button type="button" data-testid="reshare-guardian-3" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={reshareGuardian3}>
            Revoke guardian 3 and reshare
          </button>
          <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={openFromReleases}>
            Open from pasted releases
          </button>
          <button type="button" data-testid="settle-recovery" className="min-h-11 border border-ink px-3 font-mono text-xs" onClick={settleFromReleases}>
            Settle into a new holder
          </button>
          <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={downloadSpentLog}>
            Download spent log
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
          <li>On the owner profile, paste the three public cards and seal. Move public-pack.json. Keep the pad shares and the beacon shares apart from it. The pad alone does not open the pack.</li>
          <li>On the claimant profile, create a claimant key and move only the public card.</li>
          <li>On the owner profile, paste that public card and authorize it. Move only the authorization. It is not a share.</li>
          <li>On two guardian profiles, paste the pack, the claimant public key, and the authorization, then download a release.</li>
          <li>On the claimant profile, paste two releases and two pad shares, then open. One release must fail. One pad share must fail. Settlement downloads a new holder key and three new pad shares. That holder key refuses the earlier epoch. The old owner key, two saved shares, or a saved full pad, still open the old envelope.</li>
          <li>Move the spent log to a guardian profile and import it. That guardian will not issue the same nonce again. Skipping the import does not.</li>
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
        <label className="mt-3 block font-mono text-xs text-muted" htmlFor="claimant-auth">
          Guardian: owner authorization for this claimant
        </label>
        <textarea id="claimant-auth" data-testid="claimant-auth" className="mt-1 min-h-16 w-full border border-line bg-paper p-2 font-mono text-xs" value={authText} onChange={(event) => setAuthText(event.target.value)} />
        <label className="mt-3 block font-mono text-xs text-muted" htmlFor="epoch-pad">
          Two pad-share files as an array, and the beacon shares stay in this profile. The pad alone must fail.
        </label>
        <textarea id="epoch-pad" data-testid="epoch-pad" className="mt-1 min-h-16 w-full border border-line bg-paper p-2 font-mono text-xs" value={padText} onChange={(event) => setPadText(event.target.value)} />
        <label className="mt-3 block font-mono text-xs text-muted" htmlFor="spent-log">
          Guardian: spent log from the claimant
        </label>
        <textarea id="spent-log" data-testid="spent-log" className="mt-1 min-h-16 w-full border border-line bg-paper p-2 font-mono text-xs" value={spentLogText} onChange={(event) => setSpentLogText(event.target.value)} />
        <button type="button" data-testid="import-spent-log" className="mt-2 min-h-11 border border-line px-3 font-mono text-xs" onClick={importSpentLog}>
          Import spent log into this guardian
        </button>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" data-testid="release-stored" className="min-h-11 border border-ink px-3 font-mono text-xs" onClick={releaseStored}>
            Release this profile's share
          </button>
          <button type="button" data-testid="import-claimant" className="min-h-11 border border-line px-3 font-mono text-xs" onClick={importClaimantKey}>
            Import claimant key into this empty profile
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
            What leaves this browser: the page assets, and a file only if you download one. This crypto does not call a Q-VITRN API. Offline check, with the site closed: node src/lib/continuity/verify-bundle.mjs qv-key-continuity-bundle.json. That check alone is self-consistent only, because the signing keys come with the file. Add the owner's trust root and the owner fingerprint you got from the owner: node src/lib/continuity/verify-bundle.mjs qv-key-continuity-bundle.json trust-root.json &lt;owner-fingerprint&gt;
          </p>
        </section>
      )}
    </main>
  );
}

type Role = "guardian-1" | "guardian-2" | "guardian-3" | "owner" | "claimant";
const ROLES: Role[] = ["guardian-1", "guardian-2", "guardian-3", "owner", "claimant"];

function successorFor(imported: { envelope?: { envelopeDigest?: string } } | null | undefined) {
  const current = readRole("successor") as { envelope?: { previousEnvelopeDigest?: string } } | null;
  if (!current?.envelope?.previousEnvelopeDigest || !imported?.envelope?.envelopeDigest) return undefined;
  return current.envelope.previousEnvelopeDigest === imported.envelope.envelopeDigest ? current : undefined;
}

function rememberWitness(files: { shareB64?: string }[] | undefined) {
  if (!Array.isArray(files) || files.length < 2) return;
  writeRole("witness-shares", files);
  files.forEach((file, index) => downloadJson(`witness-share-${index + 1}.json`, file));
}

function witnessFor(envelope?: { vaultId?: string; epoch?: number }) {
  const stored = readRole("witness-shares");
  if (!Array.isArray(stored)) return undefined;
  const matched = stored.filter((item) => (!envelope?.vaultId || item.vaultId === envelope.vaultId) && (envelope?.epoch == null || item.epoch === envelope.epoch));
  return matched.length >= 2 ? matched : undefined;
}
function rememberBeacon(files: { shareB64?: string }[] | undefined) {
  if (!Array.isArray(files) || files.length < 2) return;
  writeRole("beacon-shares", files);
  files.forEach((file, index) => downloadJson(`beacon-share-${index + 1}.json`, file));
}

function beaconFor(envelope?: { vaultId?: string; epoch?: number }) {
  const stored = readRole("beacon-shares");
  if (!Array.isArray(stored)) return undefined;
  const matched = stored.filter((item) => (!envelope?.vaultId || item.vaultId === envelope.vaultId) && (envelope?.epoch == null || item.epoch === envelope.epoch));
  return matched.length >= 2 ? matched : undefined;
}
function rememberShares(files: { shareB64?: string }[] | undefined) {
  if (!Array.isArray(files) || files.length < 2) return;
  writeRole("pad-shares", files);
  files.forEach((file, index) => downloadJson(`pad-share-${index + 1}.json`, file));
}

function padFor(envelope?: { vaultId?: string; epoch?: number }) {
  const field = (document.getElementById("epoch-pad") as HTMLTextAreaElement | null)?.value ?? "";
  if (field.trim()) {
    try {
      const parsed = JSON.parse(field);
      if (Array.isArray(parsed)) return parsed;
      if (parsed?.shares) return parsed;
      if (parsed?.padB64 || parsed?.shareB64) return parsed;
    } catch {
      /* fall through */
    }
  }
  const stored = readRole("pad-shares");
  if (Array.isArray(stored) && stored.length >= 2) {
    const matched = stored.filter((item) => (!envelope?.vaultId || item.vaultId === envelope.vaultId) && (envelope?.epoch == null || item.epoch === envelope.epoch));
    if (matched.length >= 2) return matched;
  }
  const legacy = readRole("epoch-pad");
  if (!legacy?.padB64) return undefined;
  if (envelope?.vaultId && legacy.vaultId && legacy.vaultId !== envelope.vaultId) return undefined;
  if (envelope?.epoch != null && legacy.epoch != null && legacy.epoch !== envelope.epoch) return undefined;
  return legacy;
}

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
    for (const role of [...ROLES, "successor", "epoch-pad", "pad-shares", "beacon-shares"]) localStorage.removeItem(`qv-rehearsal:v1:${role}`);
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
