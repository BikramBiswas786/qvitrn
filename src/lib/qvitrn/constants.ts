export const ENGINE = "q-vitrn/1";

export const INTENT_SCHEMA = "q-vitrn/intent@1";
export const ANCHOR_SCHEMA = "q-vitrn/anchor@1";
export const ROSTER_SCHEMA = "q-vitrn/roster@1";
export const SIGS_SCHEMA = "q-vitrn/sigs@1";

export const ALGORITHM = "ML-DSA-65";

export const ML_DSA_65 = {
  seedBytes: 32,
  publicKeyBytes: 1952,
  secretKeyBytes: 4032,
  signatureBytes: 3309,
} as const;

/** FIPS 204 ML-DSA-44 — used by true threshold (Mithril / ePrint 2026/013). */
export const ML_DSA_44 = {
  seedBytes: 32,
  publicKeyBytes: 1312,
  secretKeyBytes: 2560,
  signatureBytes: 2420,
} as const;

export const HCS_MAX_BYTES = 1024;
export const SHA384_HEX = 96;

export const NETWORK_FEE_BPS = 150;
export const BPS = 10_000;

export const OPERATOR_ID = "0.0.10015230";
export const TOPIC_ID = "0.0.11345042";
export const TOPIC_OPEN_TX = "0.0.10015230@1793995913.874353809";
/** Auditor / custody evidence topic (I3). */
export const CUSTODY_TOPIC_ID = "0.0.11361992";
export const CUSTODY_TOPIC_OPEN_TX = "0.0.10015230@1794107888.545106910";
export const TOKEN_ID = "0.0.11345194";
export const TOKEN_CREATE_TX = "0.0.10015230@1793996653.226916223";

export const STAGE_EXECUTION = {
  escrowAccount: "0.0.11354201",
  refundSchedule: "0.0.11354202",
  earlyReleaseSequence: 25,
  bondVault: "0.0.11354662",
  bondAmount: 10000,
  bondSequence: 26,
  sequences: [15, 16, 17, 18, 19, 20, 21, 22, 23, 24],
} as const;

export const SECTORS = ["research", "corporate", "markets", "audit"] as const;
export type Sector = (typeof SECTORS)[number];

export const PAYEES = [
  { id: "0.0.10729772", label: "Desk B" },
  { id: "0.0.10728892", label: "Desk C" },
  { id: "0.0.10721162", label: "Desk D" },
  { id: "0.0.10012977", label: "Ed25519 desk" },
] as const;

export const DEFAULT_PAYEE_ALLOWLIST = ["0.0.11132244", ...PAYEES.map((item) => item.id)];

export type ToolDef = {
  name: string;
  sector: Sector;
  label: string;
  circuit: "bell" | "deutsch" | "ghz" | "maxcut";
  units: number;
  rateMicroUsd: number;
  purpose: string;
};

export const TOOLS: readonly ToolDef[] = [
  {
    name: "bell_pair",
    sector: "research",
    label: "Bell pair",
    circuit: "bell",
    units: 2,
    rateMicroUsd: 50000,
    purpose: "Two-qubit Bell pair, recomputed before the anchor",
  },
  {
    name: "deutsch_bit",
    sector: "corporate",
    label: "Deutsch bit",
    circuit: "deutsch",
    units: 5,
    rateMicroUsd: 30000,
    purpose: "Deutsch on a balanced oracle, data qubit must read 1",
  },
  {
    name: "triangle_maxcut",
    sector: "markets",
    label: "Triangle cut",
    circuit: "maxcut",
    units: 9,
    rateMicroUsd: 20000,
    purpose: "One-layer QAOA on a triangle, exact expectation",
  },
  {
    name: "ghz_parity",
    sector: "audit",
    label: "GHZ parity",
    circuit: "ghz",
    units: 3,
    rateMicroUsd: 40000,
    purpose: "Three-qubit GHZ parity, weight only on the extremes",
  },
];

/** New seal witness. Submit key, no admin key: it cannot be updated or deleted. */
export const MATERIAL_TOPIC_ID = "0.0.11384804";
/** Seals written before the immutable topic. Still verified. Its admin key cannot be removed. */
export const LEGACY_MATERIAL_TOPIC_ID = "0.0.11381220";
