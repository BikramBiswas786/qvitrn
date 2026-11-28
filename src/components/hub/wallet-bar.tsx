import { useState } from "react";
import { writeAccount } from "@/lib/qvitrn/wallet";

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;

type HashPackWindow = Window & { hashpack?: { connect?: () => Promise<{ accountId?: string }> } };

/** A visitor connects their own Hedera account. The operator account is not used for this write. */
export function HubWalletBar({ onAccount }: { onAccount: (id: string) => void }) {
  const [id, setId] = useState("");
  const [note, setNote] = useState("Connect the account that will pay the test-log write.");

  function useAccount(next: string) {
    if (!ACCOUNT.test(next)) {
      setNote("Use a testnet account id, 0.0.123.");
      return;
    }
    writeAccount(next);
    onAccount(next);
    setNote(`Connected ${next}. This account pays the write. The operator account is not used.`);
  }

  async function connectHashPack() {
    const pack = (window as HashPackWindow).hashpack;
    if (!pack?.connect) {
      setNote("HashPack is not in this browser. Install the HashPack extension, then press Connect HashPack. An Ethereum-style wallet cannot sign a Hedera topic message.");
      return;
    }
    try {
      const result = await pack.connect();
      if (result?.accountId && ACCOUNT.test(result.accountId)) useAccount(result.accountId);
      else setNote("HashPack did not return a testnet account id.");
    } catch {
      setNote("HashPack did not connect.");
    }
  }

  return (
    <section className="flex flex-col gap-2 rounded-md border border-line-dark p-3" data-testid="hub-wallet">
      <p className="font-mono text-xs text-mist">Your Hedera wallet pays this write</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-md border border-[#e85d04] px-3 font-mono text-sm" onClick={() => void connectHashPack()}>
          Connect HashPack
        </button>
        <input
          className="min-h-11 rounded-md border border-line-dark bg-panel px-2 font-mono text-sm text-foam"
          value={id}
          onChange={(event) => setId(event.target.value.trim())}
          placeholder="0.0.123"
          aria-label="Testnet account id"
        />
        <button type="button" className="min-h-11 rounded-md border border-[#e85d04] px-3 font-mono text-sm" onClick={() => useAccount(id)}>
          Use this account
        </button>
      </div>
      <p className="text-sm">{note}</p>
    </section>
  );
}
