import { useState } from "react";
import { rehearseAll } from "@/lib/continuity/alldesk.mjs";
import { rehearseDkg } from "@/lib/continuity/dkg.mjs";
import { rehearseLattice } from "@/lib/continuity/lattice.mjs";
import { CapsuleDesk } from "@/components/recovery/capsule";
import { FolioDesk } from "@/components/recovery/folio";
import { IdentityDesk } from "@/components/recovery/identity";
import { LocalDesk } from "@/components/recovery/desk4";
import { PostDesk } from "@/components/recovery/post";
import { ServiceDesk } from "@/components/recovery/servicedesk";
import { SlipDesk } from "@/components/recovery/slipdesk";

type Step = { id: string; ok: boolean; detail: string };

export function CategoryDesks({ hedera = true }: { hedera?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [note, setNote] = useState("Ready. Runs in one browser process.");
  const [dkgNote, setDkgNote] = useState("Ready. Three contributions, dealt in this tab.");
  const [allNote, setAllNote] = useState("Ready.");

  async function run() {
    setBusy(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      const report = (await rehearseLattice("lattice-canary")) as { ok: boolean; ms: number; steps: Step[] };
      setSteps(report.steps);
      setNote(report.ok ? `Lattice rehearsal passed in ${report.ms} ms. Feldman is classical. Both category-5 signatures are one process.` : "Lattice rehearsal failed closed.");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "lattice rehearsal failed");
    } finally {
      setBusy(false);
    }
  }

  async function runAll() {
    setBusy(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      const report = (await rehearseAll()) as { ok: boolean; status: string };
      setAllNote(report.status);
    } catch (cause) {
      setAllNote(cause instanceof Error ? cause.message : "the desk failed");
    } finally {
      setBusy(false);
    }
  }

  async function runDkg() {
    setBusy(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      const report = (await rehearseDkg()) as { ok: boolean; ms: number; status: string };
      setDkgNote(report.ok ? `${report.status} ${report.ms} ms.` : "DKG rehearsal failed closed.");
    } catch (cause) {
      setDkgNote(cause instanceof Error ? cause.message : "DKG rehearsal failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-8 border border-line bg-paper p-4" data-testid="category5-desks">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">Category-5 lab · runs in your browser · free</p>
      <h2 className="mt-1 font-serif text-3xl">Recovery, mail, calendar, and login, rebuilt on category-5 keys</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed">
        Hit a button and watch it run. Every desk here signs with ML-DSA-87 and SLH-DSA-SHA2-256f together, both NIST category 5, and nothing leaves this tab.{hedera ? " Your existing vault files and the Hedera topic are untouched, and the paid stamp keeps its ML-DSA-65 default." : ""}
      </p>
      <div className="mt-3 text-sm leading-relaxed" data-testid="still-open">
        <p>
          <strong>Shipped:</strong> a three-contribution key deal where no single contribution is the file key. Every share that gets combined is checked against Pedersen commitments first, so a cheating contributor is turned away, and those commitments reveal nothing about the file key. In the node test it runs as separate OS processes, each with its own private directory; the parent never reads a joint share, and the sealing process holds the file key only while it seals. Each process signs with keys it made itself, and the opener pins those keys in its own trust root when the contributions arrive, so a pack re-signed with any other keys is turned away. Recovery takes three separate files: the pad, the epoch beacon, and the epoch witness. Any two stay shut; all three open. The new holder key turns down any earlier epoch. Signed files now check against your own trust root: Action Guard, the lattice note, the capsule share list, batch seals, the folio, the desk, the slip desk, the credential issuer, and the alias directory all turn down a signing key that the trust root doesn't pin, even when the signature itself is valid. The recovery envelope checks against a trust root the pack doesn't carry, too, and a settled pack reaches its signer from that root through signed handovers. Checked without one, the pass is labelled "self-consistent only", because the keys came with the file.
        </p>
        <p className="mt-2">
          <strong>Next hardening:</strong> a witnessed three-device ceremony and an independent audit. Files someone already saved, such as an old pad, beacon, and witness together, still open that old epoch. No software can reach into a copy you've already handed out.
        </p>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-line font-mono text-xs">
              <th className="py-2 pr-3">Property</th>
              <th className="py-2 pr-3">Typical approach</th>
              <th className="py-2 pr-3">This lab</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            <tr><td className="py-2 pr-3">Split a secret</td><td className="py-2 pr-3">Typical seed backup: one level of shares, often one secret per sheet of paper.</td><td className="py-2 pr-3">Two levels: 2 of 3 groups, then 2 of 3 inside each group. Short 4-letter words with a built-in check, and drip frames that rebuild a line from whichever frames you still have.</td></tr>
            <tr><td className="py-2 pr-3">Wrap the file key</td><td className="py-2 pr-3">One key-exchange algorithm, often classical only.</td><td className="py-2 pr-3">Three locks on one key: ML-KEM-1024 + P-384 + X25519, mixed with HKDF-SHA-384. Kept separate from vault@2.</td></tr>
            <tr><td className="py-2 pr-3">Catch a bad share</td><td className="py-2 pr-3">You find out only when recovery fails.</td><td className="py-2 pr-3">A Feldman check plus a SHA-384 share hash under the category-5 signatures, run before combine. Feldman is classical; the hash is the post-quantum part.</td></tr>
            <tr><td className="py-2 pr-3">Signatures</td><td className="py-2 pr-3">One classical signature, or none.</td><td className="py-2 pr-3">ML-DSA-87 and SLH-DSA-SHA2-256f on the same bytes, so two independent families must both hold.</td></tr>
            <tr><td className="py-2 pr-3">Who can claim</td><td className="py-2 pr-3">Whoever ends up holding enough shares.</td><td className="py-2 pr-3">Releases are bound to one claimant key, and every other key is turned away. A copied public envelope needs the pad, the beacon, and the witness.</td></tr>
            <tr><td className="py-2 pr-3">Mail, calendar, login</td><td className="py-2 pr-3">Hosted mailbox, hosted calendar, centralized login.</td><td className="py-2 pr-3">Files you own plus a device key. Mail, calendar, and sign-in endpoints run on 127.0.0.1 in the node test and answer only names in your alias directory. Logins carry a selective-disclosure token sealed to a one-time ticket key.</td></tr>
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm leading-relaxed">
        How it holds together. Share lines use our own 4-letter alphabet and GF(256) drip frames. The Shamir math comes from an open-source package whose maintainers publish independent audits of that package; this app itself has not been audited. A letter is sealed to an alias card, an inbox file, and a device key that isn't in either file, and that key is wiped the moment the letter opens, so a letter opens once from its files; a kept copy re-reads from a passphrase-sealed letter store. A letter also needs a delivery receipt signed by a pinned mail host, and a 550 ends the mail session. A retired alias card wins every merge. A login seals its disclosure to a ticket key that never lands in the head file, and each authorization code is redeemed once, only by the client it was issued to, and only with its PKCE verifier. The local token endpoint returns an ML-DSA-87 ID token. In the node test, mail, name lookup, calendar, and sign-in listeners bind 127.0.0.1 only; this page binds no ports. Roadmap: a snapshot taken before a key wipe can still open what it captured, so key isolation is next.
      </p>
      <button type="button" className="mt-3 min-h-11 border border-ink bg-ink px-3 font-mono text-xs text-paper" data-testid="run-all" disabled={busy} onClick={runAll}>
        {busy ? "Running the desk…" : "Run drip frames, mail, calendar, alias, and login"}
      </button>
      <p className="mt-2 text-sm" data-testid="all-status" role="status">{allNote}</p>
      <button type="button" className="mt-3 min-h-11 border border-ink px-3 font-mono text-xs" data-testid="lattice-run" disabled={busy} onClick={run}>
        {busy ? "Running lattice…" : "Run the lattice rehearsal"}
      </button>
      <p className="mt-2 text-sm" data-testid="lattice-status" role="status">{note}</p>
      <button type="button" className="mt-3 min-h-11 border border-ink px-3 font-mono text-xs" data-testid="dkg-run" disabled={busy} onClick={runDkg}>
        {busy ? "Running DKG…" : "Run the 3-contribution DKG"}
      </button>
      <p className="mt-2 text-sm" data-testid="dkg-status" role="status">{dkgNote}</p>
      {steps ? (
        <ul className="mt-2 flex flex-col gap-1" data-testid="lattice-steps">
          {steps.map((step) => (
            <li key={step.id} className="font-mono text-xs">
              {step.ok ? "pass" : "fail"} {step.id} — {step.detail}
            </li>
          ))}
        </ul>
      ) : null}
      <SlipDesk />
      <ServiceDesk />
      <FolioDesk />
      <CapsuleDesk />
      <PostDesk />
      <IdentityDesk />
      <LocalDesk />
    </section>
  );
}
