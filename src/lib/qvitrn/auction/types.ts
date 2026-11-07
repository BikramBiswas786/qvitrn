/** Stage 6 commit-reveal uniform-price batch auction types. */

export const PRIVACY_MODEL = "commit-reveal" as const;

export type PrivacyModel = typeof PRIVACY_MODEL;

export type BatchPhase = "OPEN_COMMIT" | "REVEAL" | "SETTLED" | "FAILED";

export type OrderSide = "bid" | "ask";

export type AuctionConfig = {
  /** Commit window length in milliseconds. */
  commitWindowMs: number;
  /** Reveal window length in milliseconds after commit closes. */
  revealWindowMs: number;
  /** Minimum integer price (inclusive). */
  minPrice: number;
  /** Maximum integer price (inclusive). */
  maxPrice: number;
  /** Minimum integer size (inclusive). */
  minSize: number;
  /** Maximum integer size (inclusive). */
  maxSize: number;
  /** Required margin units reserved against the order (book entry). */
  minMargin: number;
};

export const DEFAULT_AUCTION_CONFIG: AuctionConfig = {
  commitWindowMs: 60_000,
  revealWindowMs: 60_000,
  minPrice: 1,
  maxPrice: 1_000_000,
  minSize: 1,
  maxSize: 1_000_000,
  minMargin: 1,
};

export type OrderFields = {
  side: OrderSide;
  price: number;
  size: number;
  salt: string;
  account: string;
};

export type CommitRequest = {
  batchHeight: number;
  commitment: string;
  /** Hex-encoded client public key (Hedera ED25519 SPKI or raw 32-byte, or ECDSA P-256 SPKI). */
  publicKeyHex: string;
  /** Hex-encoded signature over the commitment canonical bytes. */
  signatureHex: string;
  /** Key algorithm claimed by the client. */
  keyAlg: "ed25519" | "ecdsa-p256" | "ml-dsa-65";
  /** Margin reference id / amount booked against Stage 7/9 rails. */
  marginRef: string;
  marginAmount: number;
  account: string;
};

export type CommitRecord = CommitRequest & {
  orderId: string;
  committedAt: number;
  revealed: false | RevealPayload;
};

export type RevealPayload = OrderFields & {
  revealedAt: number;
};

export type RevealRequest = OrderFields & {
  batchHeight: number;
  orderId: string;
};

export type Fill = {
  bidOrderId: string;
  askOrderId: string;
  price: number;
  size: number;
  bidAccount: string;
  askAccount: string;
};

export type ClearingResult = {
  clearingPrice: number | null;
  matchedVolume: number;
  fills: Fill[];
  /** Tie-break rule applied when several prices maximise volume. */
  tieBreak: "midpoint-of-max-volume-prices";
};

export type ForfeiturePlan = {
  from: string;
  to: string;
  amount: number;
  signers: [string, string];
  signatures: string[];
  status: "awaiting_signatures" | "ready";
  reason: "non_reveal";
  orderId: string;
  batchHeight: number;
  marginRef: string;
  /** Honest label: plan only; nothing submitted to Hedera. */
  ledgerSubmit: false;
};

export type BatchRecord = {
  height: number;
  phase: BatchPhase;
  openedAt: number;
  commitClosesAt: number;
  revealClosesAt: number;
  config: AuctionConfig;
  orders: CommitRecord[];
  clearing: ClearingResult | null;
  forfeitures: ForfeiturePlan[];
  privacyModel: PrivacyModel;
  /** Explicit: server sees plain integers after reveal. No Paillier / HE claim. */
  ciphertextComparison: false;
  settledAt: number | null;
  failReason: string | null;
};

export type BatchStatusView = {
  height: number;
  phase: BatchPhase;
  openedAt: number;
  commitClosesAt: number;
  revealClosesAt: number;
  orderCount: number;
  revealedCount: number;
  privacyModel: PrivacyModel;
  ciphertextComparison: false;
  clearing: ClearingResult | null;
  forfeitures: ForfeiturePlan[];
  failReason: string | null;
};
