import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { resolveAccount } from "@/lib/qvitrn/fns";
import { ACCOUNT_RE, EVM_RE, forgetWallet, metaMaskInstalled, readAccount, savedBrowserWallets, setWalletMode, tryBrowserWallet, tryMetaMask, tryNewBrowserWallet, trySelectBrowserWallet, writeAccount } from "@/lib/qvitrn/wallet";
import { TOKEN_ID } from "@/lib/qvitrn/constants";

export function WalletBar({
  onAccount,
  onWallet,
  refresh = 0,
}: {
  onAccount: (id: string) => void;
  onWallet?: (wallet: { id: string; evm: string; qvusd: string }) => void;
  refresh?: number;
}) {
  const lookup = useServerFn(resolveAccount);
  const [draft, setDraft] = useState("");
  const [account, setAccount] = useState("");
  const [note, setNote] = useState(
    "Connect MetaMask on Hedera testnet. This page never asks for the private key.",
  );
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);

  useEffect(() => {
    const stored = readAccount();
    setSaved(savedBrowserWallets());
    if (stored) void accept(stored);
  }, [onAccount]);

  useEffect(() => {
    if (refresh === 0) return;
    const stored = readAccount();
    if (stored) void accept(stored);
  }, [refresh]);

  async function accept(id: string) {
    if (!ACCOUNT_RE.test(id) && !EVM_RE.test(id)) {
      setNote("Use 0.0.123, or the 0x address MetaMask shows.");
      return;
    }
    setBusy(true);
    try {
      const result = await lookup({ data: { id } });
      if (!result.ok) {
        setNote(
          EVM_RE.test(id)
            ? `New wallet ${id.slice(0, 8)}… has no Hedera account yet. Open Start (/start) and press "Set up my account": the desk creates it and sends free test HBAR and QVUSD.`
            : result.detail,
        );
        return;
      }
      writeAccount(result.id);
      setAccount(result.id);
      setDraft(result.id);
      onAccount(result.id);
      onWallet?.({ id: result.id, evm: result.evm, qvusd: result.qvusd });
      setNote(
        result.keyType && result.keyType !== "ECDSA_SECP256K1"
          ? `On testnet. ${result.balanceHbar} ℏ and ${result.qvusd} QVUSD. MetaMask can sign only an ECDSA account. This account is ${result.keyType}.`
          : `On testnet. ${result.balanceHbar} ℏ and ${result.qvusd} QVUSD. The payment is token ${TOKEN_ID}, not ℏ. In MetaMask, add that token id if the list is empty.`,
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
            void (async () => {
              if (!(await metaMaskInstalled())) return null;
              setWalletMode("metamask");
              return tryMetaMask(true);
            })()
              .then((id) => {
                if (!id) {
                  setNote('MetaMask is not installed in this browser. Press "Browser wallet" to make a testnet wallet here instead.');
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
        <button
          type="button"
          className="min-h-11 border border-line px-3 text-sm disabled:opacity-40"
          disabled={busy}
          title="Testnet only. A key is created and kept in this browser."
          onClick={() => {
            void tryBrowserWallet()
              .then((id) => {
                if (!id) return;
                setDraft(id);
                void accept(id);
              })
              .catch(() => setNote("This browser could not keep a wallet (local storage is blocked)."));
          }}
        >
          Browser wallet
        </button>
        <button
          type="button"
          className="min-h-11 border border-ink px-3 text-sm disabled:opacity-40"
          disabled={busy}
          data-testid="wallet-browser-new"
          onClick={() => {
            void tryNewBrowserWallet()
              .then((id) => {
                setSaved(savedBrowserWallets());
                if (!id) return;
                setDraft(id);
                void accept(id);
              })
              .catch(() => setNote("This browser could not keep a wallet (local storage is blocked)."));
          }}
        >
          New browser wallet
        </button>
        {account ? (
          <button
            type="button"
            className="min-h-11 border border-line px-3 text-sm"
            onClick={() => {
              forgetWallet();
              setAccount("");
              setDraft("");
              setNote("Disconnected. Connect a different wallet, or the same one, and run the steps again.");
              onAccount("");
              onWallet?.({ id: "", evm: "", qvusd: "" });
            }}
          >
            Disconnect
          </button>
        ) : null}
      </div>
      {saved.length ? (
        <div className="flex flex-wrap gap-2" data-testid="wallet-saved">
          {saved.map((address) => (
            <button
              key={address}
              type="button"
              className="min-h-11 border border-line px-2 font-mono text-xs"
              data-testid="wallet-switch"
              data-address={address}
              onClick={() => {
                void trySelectBrowserWallet(address).then((id) => {
                  if (!id) return;
                  setDraft(id);
                  void accept(id);
                });
              }}
            >
              Switch to {address.slice(0, 8)}…
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
