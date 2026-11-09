/**
 * Browser wallet for people without MetaMask. TESTNET ONLY.
 * A secp256k1 key is generated in this browser and kept in localStorage. Anyone with access
 * to this browser profile can use it. It speaks the same EIP-1193 calls the pages already use,
 * so every MetaMask path works with it. It never leaves the browser.
 */
const STORE = "qvitrn.browserWallet.v1";
const RPC = "https://testnet.hashio.io/api";

export type Eip1193 = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  isMetaMask?: boolean;
  isQvitrnBrowserWallet?: boolean;
};

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function hasBrowserWallet(): boolean {
  return Boolean(storage()?.getItem(STORE));
}

export function browserWalletAddress(): string {
  const raw = storage()?.getItem(STORE);
  if (!raw) return "";
  try {
    return (JSON.parse(raw) as { address?: string }).address ?? "";
  } catch {
    return "";
  }
}

export function forgetBrowserWallet() {
  storage()?.removeItem(STORE);
}

async function loadWallet() {
  const { Wallet, JsonRpcProvider } = await import("ethers");
  const rpc = new JsonRpcProvider(RPC, 296, { staticNetwork: true });
  const store = storage();
  if (!store) throw new Error("This browser blocks local storage, so a browser wallet cannot be kept.");
  let raw = store.getItem(STORE);
  if (!raw) {
    const fresh = Wallet.createRandom();
    raw = JSON.stringify({ address: fresh.address.toLowerCase(), key: fresh.privateKey, createdAt: new Date().toISOString(), network: "testnet" });
    store.setItem(STORE, raw);
  }
  const { key } = JSON.parse(raw) as { key: string };
  return new Wallet(key, rpc);
}

/** The raw key is needed only to sign Hedera-native bytes (relay). Stays in the browser. */
export async function browserWalletSignHedera(bodyBytes: Uint8Array): Promise<Uint8Array> {
  const wallet = await loadWallet();
  const { keccak_256 } = await import("@noble/hashes/sha3.js");
  const { secp256k1 } = await import("@noble/curves/secp256k1.js");
  const sig = secp256k1.sign(keccak_256(bodyBytes), wallet.privateKey.slice(2), { lowS: true });
  return sig.toCompactRawBytes();
}

export function browserWalletProvider(): Eip1193 {
  return {
    isQvitrnBrowserWallet: true,
    async request({ method, params = [] }) {
      const wallet = await loadWallet();
      switch (method) {
        case "eth_requestAccounts":
        case "eth_accounts":
          return [wallet.address.toLowerCase()];
        case "eth_chainId":
          return "0x128";
        case "wallet_switchEthereumChain":
        case "wallet_addEthereumChain":
        case "wallet_watchAsset":
          return null;
        case "personal_sign": {
          const [msg] = params as [string];
          const isHex = typeof msg === "string" && /^0x[0-9a-fA-F]*$/.test(msg);
          const bytes = isHex ? Uint8Array.from((msg.slice(2).match(/../g) ?? []).map((b) => Number.parseInt(b, 16))) : msg;
          return wallet.signMessage(bytes);
        }
        case "eth_sendTransaction": {
          const [tx] = params as [{ to?: string; data?: string; value?: string; gas?: string }];
          const sent = await wallet.sendTransaction({
            to: tx.to,
            data: tx.data,
            value: tx.value ? BigInt(tx.value) : 0n,
            gasLimit: tx.gas ? BigInt(tx.gas) : undefined,
          });
          return sent.hash;
        }
        default:
          return (wallet.provider as unknown as { send: (m: string, p: unknown[]) => Promise<unknown> }).send(method, params);
      }
    },
  };
}
