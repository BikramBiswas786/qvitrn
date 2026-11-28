import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/hub/guide")({
  head: () => ({ meta: [{ title: "Hub guidebook · Q-VITRN" }] }),
  component: HubGuide,
});

type Step = { n: string; title: string; body: string; img?: string; alt?: string };

const DESKS: { id: string; title: string; to: string; lead: string; steps: Step[] }[] = [
  {
    id: "fingerprint",
    title: "Record a file fingerprint",
    to: "/hub/counsel",
    lead: "A journalist or inventor writes what the file is, then chooses it. The browser signs with ML-DSA-65. The claim stays on this computer. Only the SHA-384 is written to the test log.",
    steps: [
      { n: "1", title: "Open the desk", body: "Open Record a file fingerprint. The banner says preview, test network, not independently audited.", img: "/guide/hub/g1-open.png", alt: "Fingerprint desk open" },
      { n: "2", title: "Write the claim and choose the file", body: "Example claim: Filed before the grant application. Lab notebook page 14. Choose assay-run-14.txt. The file is not uploaded.", img: "/guide/hub/g1-filled.png", alt: "Claim and file filled" },
      { n: "3", title: "Choose who pays", body: "Enter a testnet account id and press Use this account, or press Desk wallet. A selected account pays the write. The result line says paid by that account." },
      { n: "4", title: "Press Sign and write the fingerprint", body: "The lattice signature shows Matches. The public log shows a sequence. Keep the downloaded receipt. Example from this run: sequence 1339.", img: "/guide/hub/g1-result.png", alt: "Fingerprint written" },
    ],
  },
  {
    id: "readiness",
    title: "Check our readiness",
    to: "/hub/pki",
    lead: "A bank or hospital pastes the algorithms it uses. RSA and ECDH are marked Replace. The list stays on this computer. The hash is written.",
    steps: [
      { n: "1", title: "Paste the list, or upload a file", body: "Paste one algorithm per line, or upload a .txt, .csv, or .md file. The file is read in this browser. It is not uploaded to a server.", img: "/guide/hub/g2-pasted.png", alt: "Algorithms pasted" },
      { n: "2", title: "Press Mark the list", body: "RSA and ECDH are marked Replace. AES-256, ML-KEM and ML-DSA stay. This is not an HSM.", img: "/guide/hub/g2-marked.png", alt: "List marked" },
      { n: "3", title: "Press Sign and write the hash", body: "The lattice signature shows Matches. Example from this run: sequence 1346.", img: "/guide/hub/g2-result.png", alt: "Readiness written" },
    ],
  },
  {
    id: "room",
    title: "Two-key release",
    to: "/hub/room",
    lead: "A data room. Two keys sign one file. The page cannot confirm the keys belong to two people. A lost key cannot be recovered.",
    steps: [
      { n: "1", title: "Name the room and add two holders", body: "Example room: Series B data room. Holders: Ada and Lin. The name stays on this computer." },
      { n: "2", title: "Create a key for each and download the backup", body: "Press Create key, then Download key backup, for each name. The page keeps no copy. Sign stays disabled until the backup is downloaded.", img: "/guide/hub/g3-keys.png", alt: "Keys created" },
      { n: "3", title: "Choose the file and sign as each name", body: "Choose batch-7.txt. Press Sign as Ada, then Sign with this key. Press Sign as Lin, then Sign with this key." },
      { n: "4", title: "Press Write both hashes", body: "Two sequences land. Example from this run: 1360 and 1367.", img: "/guide/hub/g3-result.png", alt: "Both hashes written" },
    ],
  },
  {
    id: "evidence",
    title: "Verify a receipt",
    to: "/hub/evidence",
    lead: "No wallet. No write. A pass needs a valid ML-DSA-65 signature, the same file hash, and a sequence on the topic.",
    steps: [
      { n: "1", title: "Open the desk", body: "Paste the receipt from a write desk, then drop the same file.", img: "/guide/hub/g4-open.png", alt: "Evidence desk open" },
      { n: "2", title: "A receipt with no signer does not pass", body: "The desk returns Did not pass and says the signature did not verify. That is the working check. A real pass uses the receipt downloaded from sequence 1339, 1346, 1360 or 1367, plus the same file.", img: "/guide/hub/g4-verdict.png", alt: "Verdict for an unsigned receipt" },
    ],
  },
];

function HubGuide() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-10 sm:px-8">
      <header>
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Hub guidebook</p>
        <h1 className="mt-2 font-serif text-4xl">How the four desks work</h1>
        <p className="mt-3 text-lg leading-relaxed">
          Each desk writes a hash and a key commitment to Hedera testnet topic 0.0.11345042. The file stays on this computer. This is a test network. It is not a court order, not an HSM, and not legal evidence.
        </p>
      </header>
      <nav className="flex flex-wrap gap-2 font-mono text-sm">
        {DESKS.map((desk) => (
          <a key={desk.id} href={`#${desk.id}`} className="rounded-md border border-[#e85d04] px-3 py-2 text-foam no-underline">
            {desk.title}
          </a>
        ))}
      </nav>
      {DESKS.map((desk) => (
        <section key={desk.id} id={desk.id} className="flex flex-col gap-4">
          <h2 className="font-serif text-3xl">{desk.title}</h2>
          <p className="leading-relaxed">{desk.lead}</p>
          <Link to={desk.to} className="w-fit font-mono text-sm text-foam underline">Open this desk</Link>
          <ol className="flex flex-col gap-6">
            {desk.steps.map((step) => (
              <li key={step.n} className="flex flex-col gap-2">
                <p className="font-mono text-xs text-copper">{step.n}</p>
                <h3 className="text-lg">{step.title}</h3>
                <p className="leading-relaxed">{step.body}</p>
                {step.img ? <img src={step.img} alt={step.alt} className="rounded-md border border-line-dark" /> : null}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </main>
  );
}
