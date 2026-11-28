import { LedgerId } from "@hiero-ledger/sdk";
import { HashConnect } from "hashconnect";
import { approveViaSnap } from "@/lib/hub/metamask-snap";

const METADATA = {
  name: "Q-VITRN",
  description: "Approve a test-log write",
  url: "https://qvitrn-mu.vercel.app",
  icons: ["https://qvitrn-mu.vercel.app/icon-180.png"],
};

type Pack = { sendTransaction?: (accountId: string, tx: unknown) => Promise<{ transactionId?: string }> };

let connect: HashConnect | null = null;

/** Pair with HashPack so the next write opens an approval. */
export async function pairHashPack(): Promise<string> {
  const projectId = import.meta.env.VITE_WALLETCONNECT_ID;
  if (!projectId) {
    throw new Error("HashPack pairing needs a WalletConnect project id. Use Connect MetaMask, or enter your account id and press Use this account.");
  }
  if (!connect) {
    connect = new HashConnect(LedgerId.TESTNET, projectId, METADATA, false);
  }
  await connect.init();
  const existing = connect.connectedAccountIds[0];
  if (existing) return existing.toString();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("HashPack did not approve the pairing.")), 60000);
    connect?.pairingEvent.once((session) => {
      clearTimeout(timer);
      const id = session.accountIds?.[0];
      if (id) resolve(id);
      else reject(new Error("HashPack paired, but returned no account."));
    });
    connect?.openPairingModal();
  });
}

/** Send the topic write to the connected wallet and wait for approval. */
export async function approveTopicWrite(accountId: string, message: string): Promise<{ transactionId: string }> {
  const sdk = await import("@hiero-ledger/sdk");
  const tx = new sdk.TopicMessageSubmitTransaction()
    .setTopicId(sdk.TopicId.fromString("0.0.11345042"))
    .setMessage(message);
  const pack = (window as unknown as { hashpack?: Pack }).hashpack;
  if (pack?.sendTransaction) {
    const result = await pack.sendTransaction(accountId, tx);
    return { transactionId: result.transactionId || "approved" };
  }
  const eth = (window as unknown as { ethereum?: { request?: unknown } }).ethereum;
  if (eth?.request) {
    return approveViaSnap(message);
  }
  if (!connect) throw new Error("Connect HashPack first. MetaMask on Hedera signs EVM calls, not a topic write.");
  const receipt = await connect.sendTransaction(sdk.AccountId.fromString(accountId), tx);
  return { transactionId: receipt.transactionId?.toString() || "approved" };
}
