/**
 * Witnesses for contracts/marketplace.compact
 * Secrets are generated and held only in the browser (localStorage or memory under the connected wallet).
 * They never reach Vercel, the server, or any AI.
 */

export type MarketplacePrivateState = {
  localSecret: Uint8Array; // 32 bytes
  sharedSecret: Uint8Array; // 32 bytes, optional for cross-party ops
};

export const witnesses = {
  localSecret: ({ privateState }: { privateState: MarketplacePrivateState }) => [
    privateState,
    privateState.localSecret,
  ],
  sharedSecret: ({ privateState }: { privateState: MarketplacePrivateState }) => [
    privateState,
    privateState.sharedSecret,
  ],
};

export function createPrivateState(): MarketplacePrivateState {
  const local = new Uint8Array(32);
  const shared = new Uint8Array(32);
  crypto.getRandomValues(local);
  crypto.getRandomValues(shared);
  return { localSecret: local, sharedSecret: shared };
}
