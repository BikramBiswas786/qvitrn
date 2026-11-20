// @ts-nocheck
/**
 * Three lines per feature, Midnight seat only.
 * Tiers label. They do not hide a route.
 */

export const TIERS = ["Core", "Lab", "Research", "Synthetic"];

const ANCHOR = "Today the Midnight button is a 1-unit tNIGHT self-transfer. It proves the desk wallet spent tNIGHT. It does not carry the statement and it does not check ML-DSA or SLH-DSA.";

/** @type {{ name: string, to: string, runsLocally: string, midnightAnchor: string, tier: string }[]} */
export const INVENTORY = [
  { name: "Portable receipt", to: "/receipt", runsLocally: "ML-DSA and SLH-DSA over one named profile. The check runs in the browser.", midnightAnchor: ANCHOR, tier: "Core" },
  { name: "Vault", to: "/vault", runsLocally: "AES-256-GCM, ML-KEM-768, X25519, ML-DSA-65, SLH-DSA-SHA2-128s.", midnightAnchor: ANCHOR, tier: "Core" },
  { name: "Seal files", to: "/seal", runsLocally: "File bytes are hashed here. The epoch signs with ML-DSA-65 and SLH-DSA-SHA2-128s.", midnightAnchor: ANCHOR, tier: "Core" },
  { name: "Verify a seal", to: "/verify", runsLocally: "Recomputes the epoch statement and both signatures. No wallet.", midnightAnchor: "Lookup of a ledger sequence uses the network. Offline check of a downloaded file does not.", tier: "Core" },
  { name: "Stamp a text", to: "/stamp", runsLocally: "The text stays in the tab. Both families sign its digest.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Check a text", to: "/check", runsLocally: "Compares a pasted text to a downloaded epoch.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "AI job receipt", to: "/job", runsLocally: "Prompt, model id, and output hash can be signed. Model provenance is not established.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Seal models", to: "/models", runsLocally: "Classic, New, Both, and Hybrid stay selectable. One receipt still carries one profile.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Membership", to: "/membership", runsLocally: "Browser rehearsal of an allowlist proof. The circuit source is published.", midnightAnchor: "Not a deployed Compact proof until a proof server records one. " + ANCHOR, tier: "Lab" },
  { name: "Account timeline", to: "/timeline", runsLocally: "Downloaded epoch statements. This seat does not list a remote account.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Key card", to: "/card", runsLocally: "ML-DSA-65 key generation in the page. The secret is not uploaded.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Developer API", to: "/build", runsLocally: "The same epoch file can be recomputed without calling this site.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Action Guard", to: "/action-guard", runsLocally: "Policy checks in the browser. FROST is a classical threshold signature. ML-DSA-87 and SLH-DSA-SHA2-256f are a separate category-5 pair.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Recovery Lab", to: "/recovery", runsLocally: "Local rehearsal. Two-level 2-of-3 split. Not a production recovery ceremony.", midnightAnchor: ANCHOR, tier: "Synthetic" },
  { name: "Batch", to: "/batch", runsLocally: "Folds lines into one fingerprint in the browser.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Rollup", to: "/rollup", runsLocally: "One root, then an inclusion check, in the browser.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Witness", to: "/segwit", runsLocally: "Holds an ML-DSA-65 signature so it can be fetched back.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Consume", to: "/consume", runsLocally: "Binds a sealed message to a fingerprint.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Fault", to: "/fault", runsLocally: "Shows a receipt that names a missing leaf.", midnightAnchor: ANCHOR, tier: "Synthetic" },
  { name: "Job batch", to: "/jobbatch", runsLocally: "Folds job receipts into one root.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Escrow", to: "/escrow", runsLocally: "Local lattice approvals. No token is issued on this seat.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Threshold escrow", to: "/tescrow", runsLocally: "2-of-3 named signers, local.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Threshold signature", to: "/tthreshold", runsLocally: "Research proof of concept for a threshold ML-DSA-65. Not reviewed.", midnightAnchor: ANCHOR, tier: "Research" },
  { name: "Payment ladder", to: "/ladder", runsLocally: "Local rung logic. No QVUSD on this seat.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Custody pack", to: "/custody", runsLocally: "Bundles receipts under one root.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Spend guard", to: "/guard", runsLocally: "A lattice key can refuse a classical-only spend in the rehearsal.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Key upgrade", to: "/migrate", runsLocally: "A wallet key and an ML-DSA-65 key sign one binding locally.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Wallet relay", to: "/relay", runsLocally: "Mechanism demo. No token moves on this seat.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Royalty gate", to: "/royalty-gate", runsLocally: "Local checkpoint check. No royalty token on this seat.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Desk circuit", to: "/desk", runsLocally: "A small circuit recomputed in the browser, then signed.", midnightAnchor: ANCHOR, tier: "Synthetic" },
  { name: "Header attest", to: "/attest", runsLocally: "Signs a header with ML-DSA-65. On this seat it is a mechanism demo, not a Sepolia bond.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Fair draw", to: "/auction2", runsLocally: "A sealed bid commitment, then a public draw text.", midnightAnchor: ANCHOR, tier: "Synthetic" },
  { name: "Bridge challenge", to: "/bridge-fraud", runsLocally: "Two header claims frozen in one statement.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "No-admin cage", to: "/cage", runsLocally: "Re-checks a sealed exit note. No admin key on the page.", midnightAnchor: ANCHOR, tier: "Lab" },
  { name: "Price quote", to: "/offer", runsLocally: "The quote text is the statement. No desk fee token on this seat.", midnightAnchor: ANCHOR, tier: "Lab" },
];
