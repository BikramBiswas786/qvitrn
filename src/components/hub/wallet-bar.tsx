import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { resolveAccount } from "@/lib/qvitrn/fns";
import { pairHashPack } from "@/lib/hub/wallet-sign";
import { ensureHederaSnap } from "@/lib/hub/metamask-snap";
import { tryMetaMask, writeAccount, writeLastEvm } from "@/lib/qvitrn/wallet";

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;
const HEDERA_TESTNET = {
  chainId: "0x128",
  chainName: "Hedera Testnet",
  nativeCurrency: { name: "HBAR", symbol: "HBAR", decimals: 18 },
  rpcUrls: ["https://testnet.hashio.io/api"],
  blockExplorerUrls: ["https://hashscan.io/testnet"],
};

type HashPackWindow = Window & {
  hashpack?: { connect?: () => Promise<{ accountId?: string }> };
  ethereum?: { request?: (args: { method: string; params?: unknown[] }) => Promise<unknown>; isMetaMask?: boolean };
};

/** A visitor picks who pays: HashPack, MetaMask on Hedera testnet, the desk wallet, or an account id. */
export function HubWalletBar({ onAccount }: { onAccount: (id: string, source: string) => void }) {
  const lookup = useServerFn(resolveAccount);
  const [id, setId] = useState("");
  const [note, setNote] = useState("Choose who pays the test-log write.");

  function useAccount(next: string, how: string) {
    if (!ACCOUNT.test(next)) {
      setNote("Use a testnet account id, 0.0.123.");
      return;
    }
    writeAccount(next);
    onAccount(next, how);
    setNote(`${how}: ${next}. This account will pay the write.`);
  }

  async function connectHashPack() {
    try {
      const accountId = await pairHashPack();
      useAccount(accountId, "HashPack");
      setNote(`HashPack paired. The next write opens an approval in HashPack for ${accountId}.`);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "HashPack did not connect.");
    }
  }

  async function connectMetaMask() {
    const ethereum = (window as HashPackWindow).ethereum;
    if (!ethereum?.request) {
      setNote("MetaMask is not in this browser.");
      return;
    }
    try {
      await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: HEDERA_TESTNET.chainId }] });
    } catch {
      try {
        await ethereum.request({ method: "wallet_addEthereumChain", params: [HEDERA_TESTNET] });
      } catch {
        setNote("MetaMask did not add Hedera testnet.");
        return;
      }
    }
    const evm = await tryMetaMask(true);
    if (!evm) {
      setNote("MetaMask did not return an address.");
      return;
    }
    try {
      await ensureHederaSnap();
    } catch {
      setNote("MetaMask connected, but the Hedera Wallet Snap was not installed. A topic write needs that Snap.");
      return;
    }
    writeLastEvm(evm);
    const resolved = await lookup({ data: { id: evm } });
    if (resolved.ok) useAccount(resolved.id, "MetaMask");
    else setNote("MetaMask connected and the Snap is installed. Enter your testnet account id above, then press Use this account.");
  }

  function useDesk() {
    onAccount("desk", "desk");
    setNote("Desk wallet selected. The desk account pays this write. Your wallet is not asked to sign.");
  }

  return (
    <section className="flex flex-col gap-2 rounded-md border border-line-dark p-3" data-testid="hub-wallet">
      <p className="font-mono text-xs text-mist">Who pays this write</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-md border border-[#e85d04] px-3 font-mono text-sm" onClick={() => void connectHashPack()}>
          Connect HashPack
        </button>
        <button type="button" className="min-h-11 rounded-md border border-[#e85d04] px-3 font-mono text-sm" onClick={() => void connectMetaMask()}>
          Connect MetaMask
        </button>
        <button type="button" className="min-h-11 rounded-md border border-[#e85d04] px-3 font-mono text-sm" onClick={useDesk}>
          Desk wallet
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          className="min-h-11 rounded-md border border-line-dark bg-panel px-2 font-mono text-sm text-foam"
          value={id}
          onChange={(event) => setId(event.target.value.trim())}
          placeholder="0.0.123"
          aria-label="Testnet account id"
        />
        <button type="button" className="min-h-11 rounded-md border border-[#e85d04] px-3 font-mono text-sm" onClick={() => useAccount(id, "Account")}>
          Use this account
        </button>
      </div>
      <p className="text-sm">{note}</p>
    </section>
  );
}
