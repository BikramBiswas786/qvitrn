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

export function CategoryDesks() {
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [note, setNote] = useState("Not run. One process. Not an audit. Not sold.");
  const [dkgNote, setDkgNote] = useState("Not run. Three contributions. Not three devices. Not an audit.");
  const [allNote, setAllNote] = useState("Not run.");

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
      <p className="font-mono text-xs tracking-widest text-muted uppercase">Local category-5 desks · not sold</p>
      <h2 className="mt-1 font-serif text-3xl">One stronger desk, not their products</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed">
        These run in this browser. They do not open an existing vault file or write the Hedera topic. ML-DSA-87 and SLH-DSA-SHA2-256f are both required. The paid stamp on this site stays ML-DSA-65.
      </p>
      <p className="mt-3 text-sm leading-relaxed" data-testid="still-open">
        Distributed key generation is the button below: three contributions, and one contribution is not the file key. The node test also runs that deal as three OS processes that exchange files only. This page cannot spawn those processes. It is not a witnessed room and not an independent audit. A copied public envelope does not recover from the pad file. Recovery also needs the epoch beacon, which is a different file. A person who saved both can still open that epoch. The new holder key refuses an earlier epoch.
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-line font-mono text-xs">
              <th className="py-2 pr-3">Capability</th>
              <th className="py-2 pr-3">SSKR</th>
              <th className="py-2 pr-3">Aionda</th>
              <th className="py-2 pr-3">H33</th>
              <th className="py-2 pr-3">Zentity</th>
              <th className="py-2 pr-3">This desk</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            <tr><td className="py-2 pr-3">Two-level groups</td><td className="py-2 pr-3">Yes. UR shares. Reviewed C.</td><td className="py-2 pr-3">No</td><td className="py-2 pr-3">No</td><td className="py-2 pr-3">No</td><td className="py-2 pr-3">Yes. 2 of 3, then 2 of 3. Fountain droplets recover a share line in any order. Not UR. This app is not their reviewed C.</td></tr>
            <tr><td className="py-2 pr-3">Hybrid wrap</td><td className="py-2 pr-3">No</td><td className="py-2 pr-3">X25519 + ML-KEM-1024</td><td className="py-2 pr-3">Claimed</td><td className="py-2 pr-3">FIPS 203 named</td><td className="py-2 pr-3">ML-KEM-1024 + P-384 + X25519. HKDF-SHA-384. Not vault@2.</td></tr>
            <tr><td className="py-2 pr-3">Share check before combine</td><td className="py-2 pr-3">No</td><td className="py-2 pr-3">No</td><td className="py-2 pr-3">Shamir after central keygen</td><td className="py-2 pr-3">Not shown</td><td className="py-2 pr-3">Feldman, plus SHA-384 of the share under the category-5 signatures. Feldman is classical.</td></tr>
            <tr><td className="py-2 pr-3">Signatures</td><td className="py-2 pr-3">No PQ</td><td className="py-2 pr-3">Not this object</td><td className="py-2 pr-3">Ed25519 + Dilithium</td><td className="py-2 pr-3">Not shown</td><td className="py-2 pr-3">ML-DSA-87 + SLH-DSA-SHA2-256f. Both category 5. One process.</td></tr>
            <tr><td className="py-2 pr-3">Claimant-bound release</td><td className="py-2 pr-3">No</td><td className="py-2 pr-3">No</td><td className="py-2 pr-3">Different object</td><td className="py-2 pr-3">No</td><td className="py-2 pr-3">Yes. Another claimant is refused. The pad file alone does not open a copied envelope.</td></tr>
            <tr><td className="py-2 pr-3">What a buyer gets</td><td className="py-2 pr-3">Seed tool</td><td className="py-2 pr-3">Mailbox</td><td className="py-2 pr-3">Identity, as claimed</td><td className="py-2 pr-3">OIDC beta</td><td className="py-2 pr-3">Local send, alias card, calendar file sync, and a 60-second verifier-bound login. Not sold. Not their servers.</td></tr>
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm leading-relaxed">
        FAME on algofame.org describes guardians who can restore access and cannot spend, sealed with X25519 + ML-KEM-768. A byte-level spec was not on that page. The 2017 FAME paper is pairing attribute-based encryption, a different system, and it is not post-quantum. Neither was copied. Share lines use an original 4-letter alphabet plus GF(256) fountain droplets, not UR. The Shamir package publishes its own Cure53 and Zellic audits; this app did not commission them. A letter is sealed to an alias card. Two mailbox files merge. A retired alias wins when the cards are merged. That is not SMTP and not DNS. A calendar file merges and exports ICS without the subject. A login proof names one verifier. A different verifier refuses it. A same-id copy in this browser refuses it as soon as the nonce is spent. A verifier that never hears that spend can still accept the proof until it is 60 seconds old. That is not OIDC and not FHE. Three OS processes can deal one file in the node test. That is not a witnessed room. A saved pad does not open an epoch without its beacon. A person who saved both still can.
      </p>
      <button type="button" className="mt-3 min-h-11 border border-ink bg-ink px-3 font-mono text-xs text-paper" data-testid="run-all" disabled={busy} onClick={runAll}>
        {busy ? "Running the desk…" : "Run fountain, mail, calendar, alias, and login"}
      </button>
      <p className="mt-2 text-sm" data-testid="all-status" role="status">{allNote}</p>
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
