/**
 * Browser wallets for people without MetaMask. TESTNET ONLY.
 * Each key stays in this browser. Disconnect does not delete them, so the same
 * wallet can be used again. "New browser wallet" adds another key and switches to it.
 */
const LIST = "qvitrn.browserWallets.v2";
const ACTIVE = "qvitrn.browserWallet.active";
const LEGACY = "qvitrn.browserWallet.v1";
const RPC = "https://testnet.hashio.io/api";

export type Eip1193 = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  isMetaMask?: boolean;
  isQvitrnBrowserWallet?: boolean;
};

type Row = { address: string; key: string; createdAt: string; network: "testnet" };

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function readRows(): Row[] {
  const store = storage();
  if (!store) return [];
  let rows: Row[] = [];
  try {
    const raw = store.getItem(LIST);
    if (raw) {
      const parsed = JSON.parse(raw) as Row[];
      if (Array.isArray(parsed)) rows = parsed.filter((row) => row?.address && row?.key);
    }
  } catch {
    rows = [];
  }
  const legacy = store.getItem(LEGACY);
  if (legacy) {
    try {
      const old = JSON.parse(legacy) as Row;
      if (old?.address && old?.key && !rows.some((row) => row.address === old.address.toLowerCase())) {
        rows.unshift({ address: old.address.toLowerCase(), key: old.key, createdAt: old.createdAt || new Date().toISOString(), network: "testnet" });
      }
    } catch {
      // ignore a broken legacy row
    }
    store.removeItem(LEGACY);
    store.setItem(LIST, JSON.stringify(rows));
  }
  return rows;
}

function writeRows(rows: Row[]) {
  storage()?.setItem(LIST, JSON.stringify(rows));
}

function setActive(address: string) {
  storage()?.setItem(ACTIVE, address.toLowerCase());
}

export function hasBrowserWallet(): boolean {
  return readRows().length > 0;
}

export function listBrowserWallets(): string[] {
  return readRows().map((row) => row.address);
}

export function browserWalletAddress(): string {
  const rows = readRows();
  const active = storage()?.getItem(ACTIVE)?.toLowerCase() ?? "";
  return rows.find((row) => row.address === active)?.address ?? rows[0]?.address ?? "";
}

export function forgetBrowserWallet() {
  const store = storage();
  store?.removeItem(LIST);
  store?.removeItem(ACTIVE);
  store?.removeItem(LEGACY);
}

export function selectBrowserWallet(address: string): string {
  const hit = readRows().find((row) => row.address === address.toLowerCase());
  if (!hit) return "";
  setActive(hit.address);
  return hit.address;
}

export async function createBrowserWallet(): Promise<string> {
  const { Wallet } = await import("ethers");
  const fresh = Wallet.createRandom();
  const address = fresh.address.toLowerCase();
  const rows = readRows();
  rows.push({ address, key: fresh.privateKey, createdAt: new Date().toISOString(), network: "testnet" });
  writeRows(rows);
  setActive(address);
  return address;
}

async function loadWallet() {
  const { Wallet, JsonRpcProvider } = await import("ethers");
  const rpc = new JsonRpcProvider(RPC, 296, { staticNetwork: true });
  const store = storage();
  if (!store) throw new Error("This browser blocks local storage, so a browser wallet cannot be kept.");
  let rows = readRows();
  const active = store.getItem(ACTIVE)?.toLowerCase() ?? "";
  let row = rows.find((item) => item.address === active);
  if (!row) {
    if (!rows.length) {
      const fresh = Wallet.createRandom();
      row = { address: fresh.address.toLowerCase(), key: fresh.privateKey, createdAt: new Date().toISOString(), network: "testnet" };
      rows = [row];
      writeRows(rows);
    } else {
      row = rows[0];
    }
    setActive(row.address);
  }
  return new Wallet(row.key, rpc);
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
          const fee = await wallet.provider?.getFeeData();
          const sent = await wallet.sendTransaction({
            type: 0,
            to: tx.to,
            data: tx.data,
            value: tx.value ? BigInt(tx.value) : 0n,
            gasLimit: tx.gas ? BigInt(tx.gas) : 1_000_000n,
            gasPrice: fee?.gasPrice ?? undefined,
          });
          return sent.hash;
        }
        default:
          return (wallet.provider as unknown as { send: (m: string, p: unknown[]) => Promise<unknown> }).send(method, params);
      }
    },
  };
}
