import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { resolveAccount } from "@/lib/qvitrn/fns";
import { ACCOUNT_RE, EVM_RE, readAccount, tryHashPack, tryMetaMask, writeAccount } from "@/lib/qvitrn/wallet";
import { TOKEN_ID } from "@/lib/qvitrn/constants";

export function WalletBar({ onAccount, refresh = 0 }: { onAccount: (id: string) => void; refresh?: number }) {
  const lookup = useServerFn(resolveAccount);
  const [draft, setDraft] = useState("");
  const [account, setAccount] = useState("");
  const [note, setNote] = useState(
    "Unlock HashPack on Hedera testnet and choose an ECDSA account. This page never asks for the private key.",
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const stored = readAccount();
    if (stored) void accept(stored);
  }, [onAccount]);

  useEffect(() => {
    if (refresh === 0) return;
    const stored = readAccount();
    if (stored) void accept(stored);
  }, [refresh]);

  async function accept(id: string) {
    if (!ACCOUNT_RE.test(id) && !EVM_RE.test(id)) {
      setNote("Use 0.0.123, or the 0x address the wallet shows.");
      return;
    }
    setBusy(true);
    try {
      const result = await lookup({ data: { id } });
      if (!result.ok) {
        setNote(result.detail);
        return;
      }
      writeAccount(result.id);
      setAccount(result.id);
      setDraft(result.id);
      onAccount(result.id);
      setNote(
        result.keyType && result.keyType !== "ECDSA_SECP256K1"
          ? `On testnet. ${result.balanceHbar} ℏ and ${result.qvusd} QVUSD. HashPack's connect screen accepts ECDSA only. This account is ${result.keyType}.`
          : `On testnet. ${result.balanceHbar} ℏ and ${result.qvusd} QVUSD. The payment is token ${TOKEN_ID}, not ℏ. In HashPack, open Tokens and add that id if the list is empty.`,
      );
    } catch {
      setNote("The mirror did not answer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ruled flex flex-col gap-3 bg-paper px-3 py-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 flex-1">
        <p className="font-mono text-xs tracking-widest text-muted uppercase">
          {account ? `Wallet ${account}` : "Connect a testnet account"}
        </p>
        <p className="mt-1 text-sm text-muted">{note}</p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          className="min-h-11 border border-line bg-paper px-3 font-mono text-sm"
          value={draft}
          placeholder="0.0.10015230 or 0x…"
          onChange={(event) => setDraft(event.target.value.trim())}
        />
        <button
          type="button"
          className="min-h-11 border border-ink px-3 text-sm disabled:opacity-40"
          disabled={busy}
          onClick={() => void accept(draft)}
        >
          {busy ? "Checking…" : "Use account"}
        </button>
        <button
          type="button"
          className="min-h-11 border border-ink px-3 text-sm disabled:opacity-40"
          disabled={busy}
          onClick={() => {
            void tryHashPack()
              .then((id) => {
                if (!id) {
                  setNote(
                    "HashPack has marked https://qvitrn.vercel.app as malicious, and its pairing screen only lists ECDSA accounts already imported into the extension. 0.0.11353312 is ECDSA on the mirror, but HashPack will not show it until that account is imported there. Do not paste the private key here. You can still use the account id box.",
                  );
                  return;
                }
                setDraft(id);
                void accept(id);
              })
              .catch(() => setNote("HashPack did not approve the request."));
          }}
        >
          HashPack
        </button>
        <button
          type="button"
          className="min-h-11 border border-line px-3 text-sm"
          disabled={busy}
          onClick={() => {
            void tryMetaMask()
              .then((id) => {
                if (!id) {
                  setNote("MetaMask is not installed in this browser. Paste a 0.0 id or a 0x address.");
                  return;
                }
                setDraft(id);
                void accept(id);
              })
              .catch(() => {
                setNote("MetaMask did not approve the request.");
              });
          }}
        >
          MetaMask
        </button>
      </div>
    </section>
  );
}
