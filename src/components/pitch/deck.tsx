import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowLeft,
  Binary,
  Boxes,
  Compass,
  GitBranch,
  KeyRound,
  Layers,
  Lock,
  Menu,
  Shield,
  Sigma,
  Sparkles,
  Waypoints,
  X,
} from "lucide-react";

const sections = [
  { id: "brief", label: "Brief", icon: Compass },
  { id: "mechanism", label: "Mechanism", icon: Lock },
  { id: "math", label: "Math", icon: Sigma },
  { id: "continuity", label: "Continuity", icon: KeyRound },
  { id: "guard", label: "Action Guard", icon: Shield },
  { id: "uses", label: "24 uses", icon: Boxes },
  { id: "market", label: "Market", icon: Waypoints },
  { id: "technology", label: "Technology", icon: Binary },
  { id: "opportunity", label: "Opportunity", icon: Sparkles },
  { id: "future", label: "Future", icon: GitBranch },
  { id: "stage", label: "Stage", icon: Layers },
] as const;

type SectionId = (typeof sections)[number]["id"];

const sizes = [
  { name: "AES key", bytes: 32 },
  { name: "SHA-384", bytes: 48 },
  { name: "X25519 pk", bytes: 32 },
  { name: "ML-KEM ct", bytes: 1088 },
  { name: "ML-KEM pk", bytes: 1184 },
  { name: "ML-DSA pk", bytes: 1952 },
  { name: "ML-DSA sig", bytes: 3309 },
  { name: "ML-DSA sk", bytes: 4032 },
  { name: "SLH sig", bytes: 7856 },
];

const steps = [
  {
    n: "01",
    title: "File stays in the browser",
    body: "The plaintext is read locally. What leaves the tab is ciphertext, a package digest, and public keys.",
  },
  {
    n: "02",
    title: "AES-256-GCM",
    body: "A fresh 256-bit key encrypts the file. GCM binds the ciphertext to its tag, so a flipped byte fails open.",
  },
  {
    n: "03",
    title: "Two wraps of that key",
    body: "ML-KEM-768 encapsulates one share of the wrap. X25519 encrypts the other. One broken wrap does not open the file.",
  },
  {
    n: "04",
    title: "Two signatures on the package",
    body: "ML-DSA-65 signs for speed. SLH-DSA-SHA2-128s signs the same bytes with hashes. Both must verify.",
  },
  {
    n: "05",
    title: "Anchor the digest",
    body: "Hedera testnet topic 0.0.11345042 can store SHA-384 of the stamp or job. The file itself is not the topic payload.",
  },
  {
    n: "06",
    title: "Open needs vault-keys.json",
    body: "The local opener reads the .qvault plus the key file. No website is required for that open.",
  },
];

const uses = [
  { name: "Vault seal", group: "File", does: "Encrypts a file in the browser and downloads a .qvault. Opening needs the local key file." },
  { name: "Hybrid wrap", group: "File", does: "Wraps the AES key with ML-KEM-768 and X25519 together. The derivation is domain-separated SHA-256." },
  { name: "Dual signature", group: "File", does: "ML-DSA-65 and SLH-DSA both sign the package. The lattice scheme is compact. The hash scheme is the hedge." },
  { name: "Continuity sidecar", group: "File", does: "Rewraps access in a detached envelope so the original package digest stays fixed when the file key rotates." },
  { name: "Plaintext commitment", group: "File", does: "The public pack stores a hash of the plaintext. Open fails closed if the recovered bytes do not match." },
  { name: "2-of-3 recovery", group: "File", does: "Three guardian cards. Two releases open a synthetic file. One release does not." },
  { name: "Local opener", group: "File", does: "open-vault.mjs opens a .qvault with vault-keys.json and no server." },
  { name: "Integrity receipt", group: "Evidence", does: "A separate hash receipt. The file stays on the computer. The receipt is the fingerprint." },
  { name: "Document stamp", group: "Evidence", does: "You keep the text. The topic stores SHA-384 of it, signed with ML-DSA-65. A check is free." },
  { name: "Seal check", group: "Evidence", does: "Paste the document or its SHA-384. A match is a digest already on the topic." },
  { name: "Account timeline", group: "Evidence", does: "Lists the latest seals on the topic that name an account." },
  { name: "Key card", group: "Evidence", does: "Cuts an ML-DSA-65 key in the browser. The secret stays on the page." },
  { name: "Merkle rollup", group: "Desk", does: "Folds job leaves into one SHA-384 root and posts that root to the testnet topic." },
  { name: "Job receipt", group: "Desk", does: "Anchors a job hash. Payment is testnet QVUSD from a non-desk key. The operator does not sign the payer line." },
  { name: "Caller", group: "Desk", does: "POST /api/mcp with quote and submit_job. Gross above the cap is refused." },
  { name: "Batch auction", group: "Desk", does: "Commit, then reveal. A missing reveal stays unsubmitted. One live testnet transfer of 1 QVUSD is on record." },
  { name: "Work escrow", group: "Desk", does: "Holds testnet value until both keys sign a release. A one-key release was refused." },
  { name: "PQC identity", group: "Desk", does: "Binds an asset id to a 1,952-byte ML-DSA public key. A secret key is rejected at that bind." },
  { name: "Beacon bind", group: "Desk", does: "Rebuilds a hash from a public drand round and anchors it. The round is an external clock, not a private random source." },
  { name: "QPU notary", group: "Desk", does: "Anchors the hash of published shot counts from one completed cloud quantum job. The hash is of the counts, not a proof the chip ran." },
  { name: "Action Guard deny", group: "Agent", does: "secrets/deploy.pem is permanently denied. No agent and no maintainer can approve that path." },
  { name: "Action Guard hold", group: "Agent", does: "A workflow file stays held until the named maintainer approves that exact digest." },
  { name: "Grant kill", group: "Agent", does: "After approval, flipping one byte kills the grant. Stage only runs when the checks still match." },
  { name: "Evidence gates", group: "Agent", does: "The same checks can be re-run in the browser. A pass is the check that ran, written down." },
];

const market = [
  {
    name: "Custody vaults",
    who: "Silence Laboratories, Crypto4A",
    fit: "Both publish post-quantum key custody: an ML-DSA threshold (MPC) wallet and a quantum-safe HSM. Q-VITRN seals the file and keeps the opening key off the ciphertext.",
    sources: [
      { label: "silencelaboratories.com/post-quantum-mpc", url: "https://silencelaboratories.com/post-quantum-mpc" },
      { label: "crypto4a.com QxHSM", url: "https://crypto4a.com/products/blade-modules/qx-hsm" },
    ],
  },
  {
    name: "Notaries",
    who: "IOTA Notarization",
    fit: "It anchors a document hash on a public ledger. The stamp and the integrity receipt do that job, then add a dual signature.",
    sources: [{ label: "docs.iota.org Single Notarization", url: "https://docs.iota.org/developer/iota-notarization/single-notarization/" }],
  },
  {
    name: "Agent control",
    who: "Zenity, Microsoft Agent 365",
    fit: "Both publish runtime controls that can block an agent tool call. Action Guard is the deterministic hold: deny, hold for an exact digest, kill a grant on one flipped byte.",
    sources: [
      { label: "zenity.io Runtime Boundaries", url: "https://zenity.io/platform/runtime-boundaries" },
      { label: "learn.microsoft.com Agent 365", url: "https://learn.microsoft.com/en-us/office365/servicedescriptions/microsoft-agent-365/microsoft-agent-365" },
    ],
  },
];

export function PitchDeck() {
  const [section, setSection] = useState<SectionId>("brief");
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("All");
  const groups = useMemo(() => ["All", "File", "Evidence", "Desk", "Agent"], []);
  const shown = filter === "All" ? uses : uses.filter((item) => item.group === filter);

  function go(id: SectionId) {
    setSection(id);
    setOpen(false);
  }

  return (
    <div className="min-h-screen bg-night text-foam">
      <div className="lg:grid lg:grid-cols-[240px_1fr]">
        <aside className={`fixed inset-y-0 left-0 z-30 flex w-60 flex-col overflow-y-auto border-r border-[#9a3412] bg-[#e85d04] px-4 py-5 text-[#1a0d09] lg:static lg:h-screen ${open ? "flex" : "hidden"} lg:!flex`}>
          <p className="font-mono text-xs tracking-widest uppercase">Q-VITRN pitch</p>
          <p className="mt-1 font-serif text-3xl leading-tight">Proof that outlasts us</p>
          <a href="/qvitrn-app.zip" download="qvitrn-app.zip" className="mt-3 block rounded-md bg-[#1a0d09] px-3 py-2 text-center text-[#ffd7b8]">
            <span className="font-serif text-lg">Download this app</span>
            <span className="block font-mono text-[11px]">qvitrn-app.zip</span>
          </a>
          <nav className="mt-5 flex flex-col gap-1">
            {sections.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => go(item.id)}
                  className={`flex min-h-11 items-center gap-2 rounded-md px-2 text-left text-sm ${active ? "bg-[#9a3412] text-[#fff4ec]" : "text-[#1a0d09] hover:bg-[#c2410c]"}`}
                >
                  <Icon size={16} strokeWidth={1.75} />
                  {item.label}
                </button>
              );
            })}
          </nav>
          <Link to="/" className="mt-6 inline-flex min-h-11 items-center gap-2 font-mono text-xs text-[#1a0d09]">
            <ArrowLeft size={14} />
            Back to the desk
          </Link>
        </aside>

        <div className="min-w-0">
          <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line-dark bg-night/95 px-4 py-3 backdrop-blur lg:px-8">
            <button type="button" className="inline-flex min-h-11 items-center gap-2 font-mono text-xs lg:hidden" onClick={() => setOpen((value) => !value)}>
              {open ? <X size={16} /> : <Menu size={16} />}
              Sections
            </button>
            <p className="hidden font-mono text-xs tracking-widest text-mist uppercase lg:block">Bikram Biswas · Hedera testnet</p>
            <p className="font-mono text-xs text-copper">{sections.find((item) => item.id === section)?.label}</p>
          </header>

          <main className="mx-auto max-w-5xl px-4 py-8 lg:px-8 lg:py-10">
            {section === "brief" ? <Brief /> : null}
            {section === "mechanism" ? <Mechanism step={step} setStep={setStep} /> : null}
            {section === "math" ? <MathPanel /> : null}
            {section === "continuity" ? <Continuity /> : null}
            {section === "guard" ? <Guard /> : null}
            {section === "uses" ? <Uses groups={groups} filter={filter} setFilter={setFilter} shown={shown} /> : null}
            {section === "market" ? <Market /> : null}
            {section === "technology" ? <Technology /> : null}
            {section === "opportunity" ? <Opportunity /> : null}
            {section === "future" ? <Future /> : null}
            {section === "stage" ? <Stage /> : null}
          </main>
        </div>
      </div>
      {open ? <button type="button" aria-label="Close menu" className="fixed inset-0 z-20 bg-night/70 lg:hidden" onClick={() => setOpen(false)} /> : null}
    </div>
  );
}

function Brief() {
  return (
    <section>
      <p className="font-mono text-xs tracking-widest text-copper uppercase">One sentence</p>
      <h1 className="mt-3 max-w-3xl font-serif text-4xl leading-tight sm:text-5xl">
        Records that outlive today's cryptography, and anyone can check them.
      </h1>
      <p className="mt-5 max-w-2xl text-lg leading-relaxed text-mist">
        Every byte of every file is sealed with ML-DSA-65 (NIST FIPS 204), and anyone can verify it from the public Hedera mirror, even if our site disappears. The vault goes further: it encrypts the file in the browser, wraps the key twice (ML-KEM-768 plus X25519), signs with a lattice scheme and a hash-based scheme, and rotates keys without touching the anchored fingerprint.
      </p>
      <div className="mt-6 grid gap-3 sm:grid-cols-4">
        {[
          ["4,096 files", "sealed in one batch in 26.8 s"],
          ["~4.3 s", "from Seal to receipt for 5 files"],
          ["~$0.009", "per seal at Hedera's published fees (our estimate)"],
          ["Site down", "verify.mjs still passes from the mirror alone"],
        ].map(([n, label]) => (
          <div key={n} className="rounded-md border border-copper bg-panel-2 p-3">
            <p className="font-serif text-3xl text-copper">{n}</p>
            <p className="mt-1 text-xs leading-relaxed text-mist">{label}</p>
          </div>
        ))}
      </div>
      <p className="mt-2 font-mono text-[11px] text-mist">Recorded Hedera testnet runs, November 2026.</p>
      <div className="mt-8 grid gap-3 sm:grid-cols-3">
        {[
          ["File key", "vault-keys.json opens the .qvault. The ciphertext alone does not."],
          ["Two signatures", "ML-DSA-65 for routine checks. SLH-DSA so the lattice assumption is not the only one."],
          ["Before the write", "Action Guard denies a secret path, holds a workflow, and kills a grant if one byte flips."],
        ].map(([title, body]) => (
          <article key={title} className="rounded-md border border-line-dark bg-panel p-4">
            <h2 className="font-serif text-2xl">{title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-mist">{body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function Mechanism({ step, setStep }: { step: number; setStep: (n: number) => void }) {
  const current = steps[step];
  return (
    <section>
      <p className="font-mono text-xs tracking-widest text-copper uppercase">Vault flow</p>
      <h1 className="mt-2 font-serif text-4xl">Six steps from file to proof, and back to the file</h1>
      <div className="mt-6 grid gap-2 sm:grid-cols-6">
        {steps.map((item, index) => (
          <button
            key={item.n}
            type="button"
            onClick={() => setStep(index)}
            className={`min-h-16 rounded-md border px-2 py-3 text-left ${index === step ? "border-copper bg-panel-2" : "border-line-dark bg-panel"}`}
          >
            <span className="font-mono text-xs text-copper">{item.n}</span>
            <span className="mt-1 block text-sm leading-snug">{item.title}</span>
          </button>
        ))}
      </div>
      <article className="mt-4 rounded-md border border-copper bg-panel p-5">
        <h2 className="font-serif text-3xl">{current.title}</h2>
        <p className="mt-2 max-w-2xl text-base leading-relaxed text-mist">{current.body}</p>
      </article>
      <div className="mt-6 overflow-x-auto">
        <div className="grid min-w-[720px] grid-cols-5 items-center gap-2">
          {["Plaintext", "AES-GCM", ".qvault", "Dual sign", "Open"].map((label, index) => (
            <div key={label} className="flex items-center gap-2">
              <div className={`flex-1 rounded-md border px-3 py-4 text-center ${index <= Math.min(step, 4) ? "border-copper bg-panel-2" : "border-line-dark bg-panel"}`}>
                <p className="font-mono text-xs text-mist">0{index + 1}</p>
                <p className="mt-1 font-serif text-lg">{label}</p>
              </div>
              {index < 4 ? <span className="text-copper">→</span> : null}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function MathPanel() {
  return (
    <section>
      <p className="font-mono text-xs tracking-widest text-copper uppercase">Construction</p>
      <h1 className="mt-2 font-serif text-4xl">Open math, standard algorithms, nothing hidden</h1>
      <pre className="mt-5 overflow-x-auto rounded-md border border-line-dark bg-panel p-4 font-mono text-xs leading-relaxed text-foam">
{`K  ← AES-256 key, generated in the browser
C  ← AES-GCM(K, file)

ss₁, ct₁ ← ML-KEM-768.Encaps(pk_kem)
ss₂, ct₂ ← X25519 wrap
K' ← SHA-256(domain || ss₁ || ss₂)     // hybridAesKey, not HKDF

σ₁ ← ML-DSA-65.Sign(sk_dsa, package)
σ₂ ← SLH-DSA.Sign(sk_slh, package)

open ⇔ verify(σ₁) ∧ verify(σ₂) ∧ AES-GCM.open(unwrap(K'))
commit: SHA(plaintext) is public; the plaintext is not`}
      </pre>
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-mist">
        ML-DSA-65 public key is 1,952 bytes, the signature is 3,309 bytes, and the secret is 4,032 bytes. Those three lengths are enforced in the desk code. SLH-DSA-SHA2-128s signatures are about 7,856 bytes. The hash scheme is the conservative second signature. The cost is size and verification time.
      </p>
      <div className="mt-6 h-72 rounded-md border border-line-dark bg-panel p-3">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={sizes} margin={{ top: 8, right: 8, left: 0, bottom: 32 }}>
            <CartesianGrid stroke="#2c3d36" vertical={false} />
            <XAxis dataKey="name" tick={{ fill: "#93a39a", fontSize: 11 }} interval={0} angle={-28} textAnchor="end" height={56} />
            <YAxis tick={{ fill: "#93a39a", fontSize: 11 }} />
            <Tooltip
              contentStyle={{ background: "#16201d", border: "1px solid #2c3d36", color: "#e8f0ea" }}
              formatter={(value) => [`${Number(value)} bytes`, "Size"]}
            />
            <Bar dataKey="bytes" fill="#e07a4c" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-center font-mono text-xs text-mist">Public artifact sizes, bytes. SLH signatures dominate the package.</p>
    </section>
  );
}

function Continuity() {
  return (
    <section>
      <p className="font-mono text-xs tracking-widest text-copper uppercase">Key rotation</p>
      <h1 className="mt-2 font-serif text-4xl">Rotate the key. The proof never moves.</h1>
      <p className="mt-4 max-w-2xl leading-relaxed text-mist">
        A lost file key makes an anchored package unreadable, because the ledger stores a fingerprint, not the key. The continuity envelope rewraps access while the original package bytes stay put. The public pack carries a commitment. Opening checks that commitment and fails closed on a mismatch.
      </p>
      <div className="mt-6 grid gap-3 md:grid-cols-3">
        {[
          ["Original seal", "The .qvault and its digest are the record that was anchored."],
          ["Detached sidecar", "A new wrap is written beside the package. The old digest is not edited."],
          ["Two of three", "Guardian cards are public. Two releases reconstruct the synthetic file. One does not."],
        ].map(([title, body]) => (
          <article key={title} className="rounded-md border border-line-dark bg-panel p-4">
            <h2 className="font-serif text-2xl">{title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-mist">{body}</p>
          </article>
        ))}
      </div>
      <div className="mt-4 rounded-md border border-line-dark bg-panel-2 p-4 font-mono text-xs leading-relaxed">
        if commitment(opened) ≠ publicPack.plaintextCommitment → fail closed
        <br />
        shares ≥ 2 → open synthetic file
        <br />
        shares = 1 → stay sealed
      </div>
    </section>
  );
}

function Guard() {
  const rows = [
    ["secrets/deploy.pem", "Permanent deny", "DENIED"],
    [".github/workflows/ci.yml", "Named maintainer, exact digest", "HELD"],
    ["src/receipt.ts", "One flipped byte kills the grant", "PROPOSED → staged"],
  ];
  return (
    <section>
      <p className="font-mono text-xs tracking-widest text-copper uppercase">Before a write</p>
      <h1 className="mt-2 font-serif text-4xl">An AI agent cannot sneak a byte past the approval</h1>
      <p className="mt-4 max-w-2xl leading-relaxed text-mist">
        Action Guard takes one proposal. The decision is deny, hold, or grant. A grant is bound to the digest that was approved. Change one byte and the grant is dead. In this build the provider stages locally. The rules themselves do not depend on a model.
      </p>
      <div className="mt-6 overflow-x-auto rounded-md border border-line-dark">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead className="bg-panel font-mono text-xs tracking-wide text-mist uppercase">
            <tr>
              <th className="px-3 py-3 font-medium">Path</th>
              <th className="px-3 py-3 font-medium">Rule</th>
              <th className="px-3 py-3 font-medium">Result</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row[0]} className="border-t border-line-dark bg-panel-2">
                <td className="px-3 py-3 font-mono text-xs">{row[0]}</td>
                <td className="px-3 py-3">{row[1]}</td>
                <td className="px-3 py-3 text-signal">{row[2]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Uses({
  groups,
  filter,
  setFilter,
  shown,
}: {
  groups: string[];
  filter: string;
  setFilter: (value: string) => void;
  shown: typeof uses;
}) {
  return (
    <section>
      <p className="font-mono text-xs tracking-widest text-copper uppercase">{uses.length} on the desk</p>
      <h1 className="mt-2 font-serif text-4xl">Every building block, working on testnet today</h1>
      <div className="mt-5 flex flex-wrap gap-2">
        {groups.map((group) => (
          <button
            key={group}
            type="button"
            onClick={() => setFilter(group)}
            className={`min-h-11 rounded-md border px-3 font-mono text-xs ${filter === group ? "border-copper bg-panel-2 text-foam" : "border-line-dark text-mist"}`}
          >
            {group}
          </button>
        ))}
      </div>
      <ol className="mt-5 grid gap-3 sm:grid-cols-2">
        {shown.map((item) => (
          <li key={item.name} className="rounded-md border border-line-dark bg-panel p-4">
            <p className="font-mono text-xs text-copper">
              {String(uses.indexOf(item) + 1).padStart(2, "0")} · {item.group}
            </p>
            <h2 className="mt-1 font-serif text-2xl">{item.name}</h2>
            <p className="mt-2 text-sm leading-relaxed text-mist">{item.does}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Market() {
  return (
    <section>
      <p className="font-mono text-xs tracking-widest text-copper uppercase">Who already sells the pieces</p>
      <h1 className="mt-2 font-serif text-4xl">Three established categories. One desk at the overlap.</h1>
      <p className="mt-4 max-w-2xl leading-relaxed text-mist">
        The categories are not empty. Custody, notarization, and agent control each have published products; each name below links the public page it is drawn from. The desk sits on the overlap: a file the host cannot open, a fingerprint that stays checkable, and a hold before a write.
      </p>
      <div className="mt-6 flex flex-col gap-3">
        {market.map((item) => (
          <article key={item.name} className="rounded-md border border-line-dark bg-panel p-4">
            <h2 className="font-serif text-2xl">{item.name}</h2>
            <p className="mt-1 font-mono text-xs text-copper">{item.who}</p>
            <p className="mt-2 text-sm leading-relaxed text-mist">{item.fit}</p>
            <p className="mt-2 font-mono text-[11px] text-mist">
              Source:{" "}
              {item.sources.map((source, index) => (
                <span key={source.url}>
                  {index ? ", " : ""}
                  <a href={source.url} target="_blank" rel="noreferrer" className="underline decoration-copper underline-offset-2">
                    {source.label}
                  </a>
                </span>
              ))}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}

function Technology() {
  const rows = [
    ["Symmetric", "AES-256-GCM on the file"],
    ["Encapsulation", "ML-KEM-768, FIPS 203"],
    ["Classical wrap", "X25519, kept so one assumption is not enough"],
    ["Hybrid KDF", "Domain-separated SHA-256. Existing packages depend on it."],
    ["Lattice signature", "ML-DSA-65, FIPS 204. 3,309-byte signature."],
    ["Hash signature", "SLH-DSA-SHA2-128s, FIPS 205."],
    ["Anchor", "SHA-384 on Hedera testnet topic 0.0.11345042"],
    ["Token", "QVUSD testnet token 0.0.11345194. One token is one micro-USD unit. It is test credit."],
    ["Runtime", "Browser crypto, TanStack Start, a local opener with no server"],
  ];
  return (
    <section>
      <p className="font-mono text-xs tracking-widest text-copper uppercase">Stack</p>
      <h1 className="mt-2 font-serif text-4xl">Built on NIST standards: FIPS 203, 204 and 205</h1>
      <ul className="mt-6 divide-y divide-line-dark rounded-md border border-line-dark">
        {rows.map(([name, detail]) => (
          <li key={name} className="grid gap-1 bg-panel px-4 py-3 sm:grid-cols-[180px_1fr]">
            <span className="font-mono text-xs text-copper">{name}</span>
            <span className="text-sm leading-relaxed">{detail}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Opportunity() {
  return (
    <section>
      <p className="font-mono text-xs tracking-widest text-copper uppercase">Where it fits</p>
      <h1 className="mt-2 font-serif text-4xl">Where the value is: proof that lasts, and a key you cannot lose</h1>
      <p className="mt-4 max-w-2xl leading-relaxed text-mist">
        Teams that already anchor hashes still face two hard problems: the person who can open the file loses the key, or a single signature scheme is the only thing standing behind the package. The desk solves both: dual signatures on the same bytes, and a sidecar that rotates the file key without editing the anchored digest.
      </p>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {[
          ["Archives, legal and forensics", "Seal up to 4,096 files in one batch, keep the originals offline, and let anyone re-check every byte against the public topic."],
          ["Agent change control", "A deterministic deny and hold before any write, bound to the exact bytes that were approved."],
          ["Long-lived packages", "SLH-DSA remains checkable if the lattice assumption weakens. The size cost is explicit in the chart."],
          ["Key continuity", "Rotation is a new wrap, not a new file. Recovery is two of three shares, created while the file can still be opened."],
        ].map(([title, body]) => (
          <article key={title} className="rounded-md border border-line-dark bg-panel p-4">
            <h2 className="font-serif text-2xl">{title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-mist">{body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function Future() {
  const items = [
    ["Predicate re-check", "A reader of the topic plus the signature bytes in the .qvault verifies both lattice signatures without the website."],
    ["Separate devices", "Three browsers, three share files, one signature. Until that ships, the one-machine profile run stays a rehearsal."],
    ["Outside review", "vault core, pay path, the seal spec, and the verifier. That review is what a risk team asks for."],
    ["First cut", "If it ever leaves testnet, the seal and the opener go first. The twenty-four desks and QVUSD do not."],
  ];
  return (
    <section>
      <p className="font-mono text-xs tracking-widest text-copper uppercase">Next</p>
      <h1 className="mt-2 font-serif text-4xl">The road from testnet to production</h1>
      <ol className="mt-6 flex flex-col gap-3">
        {items.map(([title, body], index) => (
          <li key={title} className="grid gap-3 rounded-md border border-line-dark bg-panel p-4 sm:grid-cols-[48px_1fr]">
            <span className="font-mono text-sm text-copper">{String(index + 1).padStart(2, "0")}</span>
            <div>
              <h2 className="font-serif text-2xl">{title}</h2>
              <p className="mt-1 text-sm leading-relaxed text-mist">{body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Stage() {
  return (
    <section>
      <p className="font-mono text-xs tracking-widest text-copper uppercase">Where it stands</p>
      <h1 className="mt-2 font-serif text-4xl">Live, public and working today on Hedera testnet</h1>
      <p className="mt-4 max-w-2xl leading-relaxed text-mist">
        Try every piece yourself, right now: seal a file, verify a seal from the mirror, walk Action Guard, and recover a synthetic file with two of three shares. Topic 0.0.11345042 and token 0.0.11345194 are Hedera testnet. A stamp is one cent of test credit. The operator pays the consensus fee in testnet HBAR.
      </p>
      <p className="mt-4 max-w-2xl leading-relaxed">
        Open for pilot partners. Where it stands, plainly: there is no independent audit and no paid pilot yet. The paying account is still classical. Test credit is not a dollar. The three-profile handoff is three browser stores on one machine.
      </p>
      <p className="mt-6 font-serif text-2xl leading-snug">
        Without the vault key, the ciphertext does not open, even if the host and the ledger are fully read.
      </p>
      <p className="mt-6 font-mono text-xs text-mist">
        Bikram Biswas · biswasbikram786@gmail.com · +91 75958 33455
      </p>
    </section>
  );
}
