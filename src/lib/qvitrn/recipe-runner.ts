/**
 * Runs one /start recipe for the connected wallet, shared by /start and the Quick run panel on
 * every service page. Check first, charge second; if a paid service still refuses after the
 * payment, every payment made in that run is refunded automatically (idempotent on the server).
 */
import { payCredit, personalSign, refundCredit, type Payment } from "./onboard-browser";
import type { Evidence, Recipe, RecipeResult } from "./recipes";
import { ONBOARD_TOPIC_ID } from "./onboard-core.mjs";
import { SERVICE_PRICE_QVUSD, waitReceipt, walletProvider } from "./wallet";

export type RunOutcome = { ok: boolean; result?: RecipeResult; error?: string; refunds: Evidence[] };

export async function runRecipe(recipe: Recipe, who: { evm: string; accountId: string }, onStep: (s: string) => void): Promise<RunOutcome> {
  const payments: Payment[] = [];
  try {
    const result = await recipe.run({
      accountId: who.accountId,
      evm: who.evm,
      onStep,
      pay: async (service, request) => {
        onStep(`Paying ${SERVICE_PRICE_QVUSD} QVUSD credit (lattice-signed)`);
        const p = await payCredit(who.evm, service, request, SERVICE_PRICE_QVUSD);
        payments.push(p);
        onStep("Paid. Running the service");
        return p;
      },
      personalSign: async (message) => {
        onStep("Approve the signature in your wallet");
        return personalSign(who.evm, message);
      },
      sendEvm: async (tx) => {
        onStep("Approve the transaction in your wallet");
        const provider = await walletProvider();
        if (!provider?.request) throw new Error("No wallet in this browser.");
        try {
          await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x128" }] });
        } catch {
          // The browser wallet is always on Hedera testnet; MetaMask may need the add prompt.
          await provider
            .request({
              method: "wallet_addEthereumChain",
              params: [{ chainId: "0x128", chainName: "Hedera Testnet", nativeCurrency: { name: "HBAR", symbol: "HBAR", decimals: 18 }, rpcUrls: ["https://testnet.hashio.io/api"], blockExplorerUrls: ["https://hashscan.io/testnet"] }],
            })
            .catch(() => undefined);
        }
        const hash = await provider.request({ method: "eth_sendTransaction", params: [{ from: who.evm, ...tx }] });
        if (typeof hash !== "string") throw new Error("The wallet did not send.");
        const mined = await waitReceipt(hash);
        if (!mined.ok) throw new Error(mined.status === "timeout" ? "Still pending; check HashScan in a minute." : "The transaction failed on-chain.");
        return hash;
      },
    });
    return { ok: result.ok, result, refunds: [] };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    const refunds: Evidence[] = [];
    for (const p of payments) {
      if (!p.authHash) continue;
      onStep("The service refused after payment; refunding the credit");
      const r = await refundCredit(who.evm, p.authHash, error);
      refunds.push(
        r.ok
          ? { label: `Refunded ${p.amount} QVUSD credit${r.already ? " (already done)" : ""}`, tx: r.refundCreditTx, sequence: r.refundSequence, topic: ONBOARD_TOPIC_ID }
          : { label: `Refund pending: ${r.detail}` },
      );
    }
    return { ok: false, error, refunds };
  }
}
