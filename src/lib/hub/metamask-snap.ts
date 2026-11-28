const SNAP_ID = "npm:@hashgraph/hedera-wallet-snap";
const TOPIC = "0.0.11345042";

type Eth = { request: (args: { method: string; params?: unknown }) => Promise<unknown> };

function ethereum(): Eth | null {
  return (window as unknown as { ethereum?: Eth }).ethereum || null;
}

/** Install the Hedera Wallet Snap if MetaMask does not have it. */
export async function ensureHederaSnap(): Promise<void> {
  const eth = ethereum();
  if (!eth) throw new Error("MetaMask is not in this browser.");
  const snaps = (await eth.request({ method: "wallet_getSnaps" })) as Record<string, unknown> | null;
  if (snaps?.[SNAP_ID]) return;
  await eth.request({ method: "wallet_requestSnaps", params: { [SNAP_ID]: {} } });
}

/** Send the topic write through the Hedera Wallet Snap. MetaMask opens an approval. */
export async function approveViaSnap(message: string): Promise<{ transactionId: string }> {
  const eth = ethereum();
  if (!eth) throw new Error("MetaMask is not in this browser.");
  await ensureHederaSnap();
  const result = (await eth.request({
    method: "wallet_invokeSnap",
    params: {
      snapId: SNAP_ID,
      request: {
        method: "hcs/submitMessage",
        params: { network: "testnet", topicId: TOPIC, message },
      },
    },
  })) as { transactionId?: string } | string | null;
  const id = typeof result === "string" ? result : result?.transactionId || "approved";
  return { transactionId: id };
}
