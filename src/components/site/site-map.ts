/**
 * One map of the whole app, used by the drawer, the Products and Demos hubs, the home page and the guide.
 * Routes that are not listed here still work; they are just not in the menu (see HIDDEN_ROUTES).
 */

export type Entry = {
  to: string;
  /** Short menu name. */
  name: string;
  /** One plain sentence: what you can do here. */
  line: string;
  /** Price as the page states it. */
  price: string;
  /** Anchor on /guide with the step-by-step walkthrough. */
  guide: string;
  /** Short badge, e.g. "Free" or "Simulated". */
  badge?: string;
};

export type Section = { title: string; blurb: string; items: Entry[] };

export const HUB: Entry[] = [
  { to: "/hub/pki", name: "Check our readiness", line: "Paste the algorithms you use today. The list can be signed and recorded on the test log. It is advisory, not an HSM or a certificate.", price: "No account. No wallet. No test credit.", guide: "hub-pki", badge: "Preview" },
  { to: "/hub/room", name: "Two-key release", line: "Two-key release record. Two distinct keys sign one file. This page can't confirm they belong to two different people.", price: "No account. No wallet. No test credit.", guide: "hub-room", badge: "Preview" },
  { to: "/hub/counsel", name: "Record a file fingerprint", line: "Write what you are recording, then choose the file. The claim text is sent to the server; only the file fingerprint goes on the public test log.", price: "No account. No wallet. No test credit.", guide: "hub-counsel", badge: "Preview" },
  { to: "/hub/evidence", name: "Verify a receipt", line: "Drop the receipt, then the file. You'll get Pass, Check needed, or Did not pass, with the reason.", price: "No account. No wallet. No test credit.", guide: "hub-evidence", badge: "Preview" },
];

export const START: Entry[] = [
  { to: "/start", name: "Free setup", line: "Get test credit for the tools that charge 1 QVUSD. The hub desks do not use this.", price: "Free", guide: "start", badge: "Step 1" },
  { to: "/swap", name: "Get QVUSD", line: "Already have testnet HBAR? Swap 1 HBAR for 50 QVUSD of test credit in a single transaction.", price: "1 HBAR → 50 QVUSD", guide: "swap" },
];

export const PRODUCT_SECTIONS: Section[] = [
  {
    title: "Protect and prove your files",
    blurb: "The core of Q-VITRN. Lock a file so only you can open it, or prove every byte of it on a public ledger.",
    items: [
      { to: "/vault", name: "Vault", line: "Lock any file up to 8 MB with post-quantum keys. Only your key file opens it again.", price: "Free to seal and open", guide: "vault", badge: "Free" },
      { to: "/seal", name: "Seal files", line: "Fingerprint up to 4,096 files and get one public receipt that proves no byte ever changed.", price: "1 QVUSD per batch", guide: "seal" },
      { to: "/verify", name: "Verify a seal", line: "Paste a seal number and get PASS or the exact rule that failed. Straight from the public ledger.", price: "Free", guide: "verify", badge: "Free" },
    ],
  },
  {
    title: "Stamp and check text",
    blurb: "Fast receipts for a short document, a clause, or a single line.",
    items: [
      { to: "/stamp", name: "Stamp a text", line: "Put a signed fingerprint of a short text on the public ledger. The text itself stays with you.", price: "1 QVUSD", guide: "stamp" },
      { to: "/check", name: "Check a text", line: "Paste a text or its fingerprint and see if it was stamped. Anyone can do this.", price: "Free", guide: "check", badge: "Free" },
      { to: "/job", name: "AI job receipt", line: "Lock in which prompt, model and output you produced, in one signed receipt.", price: "1 QVUSD", guide: "job" },
    ],
  },
  {
    title: "Choose and inspect",
    blurb: "Pick the kind of proof you hand over, and look up what an account has sealed.",
    items: [
      { to: "/models", name: "Seal models", line: "Classic, New, Both or Hybrid: pick the proof you want. Classic stays the default.", price: "Free", guide: "models", badge: "Free" },
      { to: "/timeline", name: "Account timeline", line: "See the latest seals on the public topic that name an account.", price: "Free", guide: "timeline", badge: "Free" },
      { to: "/card", name: "Key card", line: "Make a post-quantum ML-DSA-65 key in your browser. The secret never leaves the page.", price: "Free", guide: "card", badge: "Free" },
      { to: "/build", name: "Developer API", line: "Record and verify AI job receipts from your own code over one JSON-RPC endpoint.", price: "1 QVUSD per receipt", guide: "build" },
    ],
  },
];

/** The two main attractions: top-level in the menu, featured on the home page. */
export const FEATURED: (Entry & { menuNote: string; pitch: string; points: string[] })[] = [
  {
    to: "/action-guard",
    name: "Action Guard",
    menuNote: "A human approves every AI agent change",
    line: "Your AI agent proposes a code change, a named person approves the exact bytes, and a one-byte change voids the approval.",
    pitch: "Let AI agents write code without letting them ship secrets or rewrite your CI.",
    points: [
      "Secret files are always denied. No agent and no person can approve them.",
      "CI changes wait for a named maintainer to approve that exact digest.",
      "Staging needs a 2-of-3 FROST signature from a three-party key generation plus an ML-DSA-87 and SLH-DSA-SHA2-256f pair.",
    ],
    price: "Free",
    guide: "action-guard",
    badge: "Demo + GitHub read",
  },
  {
    to: "/recovery",
    name: "Recovery Lab",
    menuNote: "Rehearse getting a lost key back",
    line: "Lose a key, not your records: rehearse guardian recovery, split backups, mail and login on category-5 keys.",
    pitch: "Find out how you would get your records back before you ever need to.",
    points: [
      "A full guardian recovery runs end to end in your browser and gives you a report.",
      "Backups split two levels deep: 2 of 3 groups, then 2 of 3 inside each group.",
      "Every desk in the lab signs with ML-DSA-87 and SLH-DSA-SHA2-256f, both NIST category 5.",
    ],
    price: "Free",
    guide: "recovery",
    badge: "Synthetic data",
  },
];

export const DEMO_SECTIONS: Section[] = [
  {
    title: "Proofs and receipts",
    blurb: "Different ways to fold, store and challenge receipts on the ledger.",
    items: [
      { to: "/batch", name: "Batch", line: "Fold several lines into one fingerprint and seal them as one ledger message.", price: "1 QVUSD", guide: "batch" },
      { to: "/rollup", name: "Rollup", line: "Post one root for many items, then prove a single item belongs to it.", price: "1 QVUSD", guide: "rollup" },
      { to: "/segwit", name: "Witness", line: "Store a whole 3,309-byte ML-DSA-65 signature where anyone can fetch it back.", price: "1 QVUSD", guide: "segwit" },
      { to: "/consume", name: "Consume", line: "Mark a sealed message as used by binding it to the fingerprint you checked.", price: "1 QVUSD", guide: "consume" },
      { to: "/fault", name: "Fault", line: "Catch a receipt that names an item missing from the anchored root.", price: "Free", guide: "fault" },
      { to: "/jobbatch", name: "Job batch", line: "Fold four AI job receipts into one root and settle a 90/10 split.", price: "1 QVUSD", guide: "jobbatch" },
    ],
  },
  {
    title: "Approvals and payments",
    blurb: "Release a test payment or a deal only when the right post-quantum signatures are present.",
    items: [
      { to: "/escrow", name: "Escrow", line: "Lock a payment note that releases only with two lattice approvals.", price: "1 QVUSD", guide: "escrow" },
      { to: "/tescrow", name: "Threshold escrow", line: "Any 2 of 3 named signers can release. One signer alone cannot.", price: "1 QVUSD", guide: "tescrow" },
      { to: "/tthreshold", name: "Threshold signature", line: "Three shares make one standard ML-DSA-65 signature. Research proof of concept.", price: "1 QVUSD", guide: "tthreshold" },
      { to: "/ladder", name: "Payment ladder", line: "Set up payment rungs and release 1 QVUSD on the fast rung.", price: "1 QVUSD", guide: "ladder" },
      { to: "/custody", name: "Custody pack", line: "Bundle your receipts into one auditor pack with a single anchored root.", price: "Free", guide: "custody" },
      { to: "/guard", name: "Spend guard", line: "Register a lattice key, then watch a classical-only spend get refused.", price: "1 QVUSD", guide: "guard" },
      { to: "/migrate", name: "Key upgrade", line: "Your wallet key and a new ML-DSA-65 key both sign one binding.", price: "1 QVUSD", guide: "migrate" },
      { to: "/relay", name: "Wallet relay", line: "Your wallet sends 1 QVUSD to a desk test wallet through the EVM path.", price: "Free", guide: "relay" },
      { to: "/royalty-gate", name: "Royalty gate", line: "A royalty pays out only after a checkpoint is on the ledger.", price: "1 QVUSD", guide: "royalty-gate" },
    ],
  },
  {
    title: "Ledger experiments",
    blurb: "Short, self-contained experiments that show one mechanism each.",
    items: [
      { to: "/desk", name: "Desk circuit", line: "Re-run a small Bell-pair circuit in your browser, sign it, and anchor the result.", price: "1 QVUSD", guide: "desk" },
      { to: "/attest", name: "Header attest", line: "Sign a finalized Sepolia block header with ML-DSA-65 and anchor it.", price: "1 QVUSD", guide: "attest" },
      { to: "/auction2", name: "Fair draw", line: "Commit a sealed bid, then draw a winner from a public randomness pulse.", price: "1 QVUSD", guide: "auction2" },
      { to: "/bridge-fraud", name: "Bridge challenge", line: "Post a header claim and watch a challenger flag a conflicting one.", price: "1 QVUSD", guide: "bridge-fraud" },
      { to: "/cage", name: "No-admin cage", line: "Re-check a contract with no admin and one pre-sealed exit.", price: "Free", guide: "cage" },
      { to: "/offer", name: "Price quote", line: "Get a whole-number quote with the 1.5% desk fee. Fractions are refused.", price: "Free", guide: "offer" },
    ],
  },
];

export const PRODUCTS: Entry[] = PRODUCT_SECTIONS.flatMap((s) => s.items);
export const DEMOS: Entry[] = DEMO_SECTIONS.flatMap((s) => s.items);
/** Every service with a walkthrough: products, featured labs and demos. */
export const ALL_SERVICES: Entry[] = [...START, ...PRODUCTS, ...FEATURED, ...DEMOS];

export type FooterLink = { label: string; to?: string; href?: string };

export const FOOTER: { title: string; links: FooterLink[] }[] = [
  {
    title: "Learn",
    links: [
      { label: "Guide", to: "/guide" },
      { label: "Why post-quantum", to: "/why" },
      { label: "How the seal works", to: "/method" },
      { label: "Ideas we borrowed", to: "/borrowed" },
    ],
  },
  {
    title: "Evidence",
    links: [
      { label: "Evidence and gates", to: "/evidence" },
      { label: "Ten live stages", to: "/stages" },
      { label: "Launch readiness", to: "/ready" },
      { label: "Ledger (spreadsheet)", href: "/papers/ledger.xlsx" },
    ],
  },
  {
    title: "Read",
    links: [
      { label: "Pitch", to: "/pitch" },
      { label: "Guidebook (PDF)", href: "/papers/guidebook.pdf" },
      { label: "Whitepaper (PDF)", href: "/papers/whitepaper.pdf" },
      { label: "Download the offline app", href: "/qvitrn-app.zip" },
    ],
  },
];

/**
 * Still served, not in the menu.
 * /compare and /papers: removed from the menu at the owner's request.
 * /services: replaced by the Products and Demos hubs.
 * /books, /path, /field: older background notes on fees and context, not services.
 * /starstream: redirects to /borrowed.
 */
export const HIDDEN_ROUTES = ["/compare", "/papers", "/services", "/books", "/path", "/field", "/starstream"] as const;

export const DEMO_PATHS = new Set<string>(DEMOS.map((d) => d.to));
