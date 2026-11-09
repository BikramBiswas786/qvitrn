export const PASS_SCHEMA = "q-vitrn/pass@1";
export const PASS_CLAIM_AMOUNT = 10_000;
export const PASS_CLAIM_SELECTOR = "0xbd66528a";

export const PASS_HONESTY =
  "The claim contract holds QVUSD (a test token) and has no withdraw. Each address can take 10,000 units once (a legacy faucet grant, not a price; every service costs 1 or 2 QVUSD and the default onboarding is /start). The contract does not verify ML-DSA on-chain: it stores keccak256 of whatever 32 bytes it is given and accepts any non-zero value. The lattice signature is verified off-chain, by this desk's server, before the page prepares a claim. The desk also allows 2 claims per IP per day and 15 for the whole desk per day. Those limits apply only to this page. Anyone who calls the contract directly can skip them, so this is a testnet faucet, not a lattice account. Hedera moves the token with a classical key. This does not make the base layer post-quantum.";

export type ServiceGate = "free" | "qvusd" | "two-keys" | "read" | "wallet";

export type ServiceCard = {
  id: string;
  name: string;
  href: string;
  cost: string;
  gate: ServiceGate;
  youDo: string;
};

export const SERVICES: readonly ServiceCard[] = [
  {
    id: "stamp",
    name: "Stamp",
    href: "/stamp",
    cost: "1 QVUSD",
    gate: "qvusd",
    youDo: "Paste the text. The page signs it with a lattice key that stays in the browser. Your wallet pays one stamp.",
  },
  {
    id: "desk",
    name: "Desk circuit",
    href: "/",
    cost: "1 QVUSD",
    gate: "qvusd",
    youDo: "Pick Bell, Deutsch, a triangle cut, or GHZ. The page recomputes it, signs the intent, and anchors a SHA-384.",
  },
  {
    id: "batch",
    name: "Batch",
    href: "/batch",
    cost: "1 QVUSD",
    gate: "qvusd",
    youDo: "Paste lines. They fold into one Merkle root. The topic stores the root, not the lines.",
  },
  {
    id: "rollup",
    name: "Rollup",
    href: "/rollup",
    cost: "1 QVUSD",
    gate: "qvusd",
    youDo: "Same fold as Batch, used when you want the root checked against a later leaf.",
  },
  {
    id: "job",
    name: "Job",
    href: "/job",
    cost: "1 QVUSD (cap 1 QVUSD)",
    gate: "qvusd",
    youDo: "Name a tool, a payee, and a payload hash. The server never needs the file.",
  },
  {
    id: "relay",
    name: "Relay",
    href: "/relay",
    cost: "1 QVUSD transfer",
    gate: "two-keys",
    youDo: "Build a transfer. Your wallet signs the frozen bytes. The desk does not sign as you.",
  },
  {
    id: "escrow",
    name: "Escrow",
    href: "/escrow",
    cost: "1 QVUSD",
    gate: "two-keys",
    youDo: "Lock a job payment. Release needs the worker and a second signature. A deadline can refund.",
  },
  {
    id: "tescrow",
    name: "Threshold escrow",
    href: "/tescrow",
    cost: "1 QVUSD",
    gate: "two-keys",
    youDo: "Two of the named lattice keys must agree before the release note is accepted.",
  },
  {
    id: "tthreshold",
    name: "T-threshold",
    href: "/tthreshold",
    cost: "1 QVUSD",
    gate: "two-keys",
    youDo: "Split a lattice authorization into shares. One share is not a signature.",
  },
  {
    id: "ladder",
    name: "Ladder",
    href: "/ladder",
    cost: "1 QVUSD (fast) or 2 (threshold)",
    gate: "qvusd",
    youDo: "A small payment uses the fast lattice. A larger one asks for ML-DSA-65.",
  },
  {
    id: "custody",
    name: "Custody pack",
    href: "/custody",
    cost: "Free to read",
    gate: "read",
    youDo: "Pack the account ids and topic sequences an auditor should re-check. The pack is a hash, not a new token.",
  },
  {
    id: "migrate",
    name: "Migrate",
    href: "/migrate",
    cost: "1 QVUSD",
    gate: "wallet",
    youDo: "Your current key signs that a new lattice key speaks for the account. The account key on Hedera does not change.",
  },
  {
    id: "guard",
    name: "Guard",
    href: "/guard",
    cost: "1 QVUSD",
    gate: "two-keys",
    youDo: "Commit a spend, then reveal it. Two different reveals for one nonce are the fault.",
  },
  {
    id: "jobbatch",
    name: "Job batch",
    href: "/jobbatch",
    cost: "1 QVUSD",
    gate: "qvusd",
    youDo: "Fold several job hashes. The default is a Merkle root. A STARK is a separate mode and is labeled when it is not real.",
  },
  {
    id: "attest",
    name: "Attest",
    href: "/attest",
    cost: "Free to count",
    gate: "two-keys",
    youDo: "Collect distinct verifiers on one intent. The gate opens only when the count reaches k.",
  },
  {
    id: "auction2",
    name: "Auction",
    href: "/auction2",
    cost: "1 QVUSD",
    gate: "two-keys",
    youDo: "Commit a bid. Reveal later. The draw mixes a public drand pulse with a lattice signature. It is not a quantum random source.",
  },
  {
    id: "bridge",
    name: "Bridge fraud",
    href: "/bridge-fraud",
    cost: "1 QVUSD bond",
    gate: "two-keys",
    youDo: "Post a header. Someone else can post a different header at the same height. The mismatch is the fraud.",
  },
  {
    id: "royalty",
    name: "Royalty gate",
    href: "/royalty-gate",
    cost: "1 QVUSD",
    gate: "qvusd",
    youDo: "A checkpoint hash has to exist before the royalty note is accepted.",
  },
  {
    id: "witness",
    name: "Witness",
    href: "/segwit",
    cost: "Free to read",
    gate: "read",
    youDo: "The full 3,309-byte signature is stored where a stranger can fetch it. The topic note stays under 600 bytes.",
  },
  {
    id: "cage",
    name: "Cage",
    href: "/cage",
    cost: "Free to check",
    gate: "read",
    youDo: "One token sits in a contract with no admin. The operator key already failed to pull it out.",
  },
  {
    id: "check",
    name: "Check",
    href: "/check",
    cost: "Free",
    gate: "free",
    youDo: "Paste a document or its SHA-384. A match means that digest is on the topic.",
  },
  {
    id: "consume",
    name: "Consume",
    href: "/consume",
    cost: "Free",
    gate: "free",
    youDo: "Mark a topic sequence as read by binding it to the digest you checked.",
  },
  {
    id: "fault",
    name: "Fault",
    href: "/fault",
    cost: "Free to judge",
    gate: "read",
    youDo: "Compare a signed leaf with the anchored root. A missing leaf is a fault. It does not move the bond by itself.",
  },
  {
    id: "offer",
    name: "Offer",
    href: "/offer",
    cost: "1 QVUSD (cap 1 QVUSD)",
    gate: "qvusd",
    youDo: "Quote a job. Gross above 1,000,000 micro-USD is refused.",
  },
];

export function passMessage(accountId: string, evm: string, amount: number): string {
  return `${PASS_SCHEMA}\n${accountId}\n${evm.toLowerCase()}\n${amount}`;
}

export function claimCalldata(sigHashHex: string): string {
  const body = sigHashHex.replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(body)) throw new Error("sigHash must be 32 bytes.");
  return PASS_CLAIM_SELECTOR + body;
}
