/** Public desk test-wallet roster (account IDs only — never private keys). */
export type DeskWallet = {
  id: string;
  label: string;
  accountId: string;
  signerType: string;
  /** True until this wallet has been used in a desk e2e run on this page. */
  fresh?: boolean;
};

export const DESK_WALLETS: DeskWallet[] = [
  {
    id: "agentUserA",
    label: "agentUserA (used)",
    accountId: "0.0.11360721",
    signerType: "desk-held-agentUserA",
  },
  {
    id: "agentUserB",
    label: "agentUserB (used)",
    accountId: "0.0.11360722",
    signerType: "desk-held-agentUserB",
  },
  {
    id: "agentUserC",
    label: "agentUserC (used)",
    accountId: "0.0.11360723",
    signerType: "desk-held-agentUserC",
  },
  {
    id: "agentUserD",
    label: "agentUserD (e2e-tested)",
    accountId: "0.0.11363363",
    signerType: "desk-held-agentUserD-fresh",
    fresh: false,
  },
];

export function deskWalletById(id: string): DeskWallet | undefined {
  return DESK_WALLETS.find((w) => w.id === id);
}

export function deskWalletByAccount(accountId: string): DeskWallet | undefined {
  return DESK_WALLETS.find((w) => w.accountId === accountId);
}

export const MIRROR_TOPIC = "https://hashscan.io/testnet/topic/0.0.11345042";
export const MIRROR_ACCOUNT = (id: string) => `https://hashscan.io/testnet/account/${id}`;
export const MIRROR_TX = (tx: string) => `https://hashscan.io/testnet/transaction/${encodeURIComponent(tx)}`;
export const MIRROR_SEQ = (seq: string) =>
  `https://hashscan.io/testnet/topic/0.0.11345042/${encodeURIComponent(seq)}`;
