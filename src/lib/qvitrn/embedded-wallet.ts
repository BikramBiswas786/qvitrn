/**
 * Browser wallets for people without MetaMask. TESTNET ONLY (Hedera testnet, chain 296).
 * Each key stays in this browser. Disconnect does not delete them, so the same
 * wallet can be used again. "New browser wallet" adds another key and switches to it.
 *
 * Keys are encrypted at rest with a non-extractable AES-GCM key kept in IndexedDB,
 * so a copy of localStorage alone does not reveal them. Every signature and every
 * transaction asks the user first. (A script running on this page can still ask the
 * browser to decrypt; a passphrase or passkey is the next step.)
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

type Sealed = { iv: string; ct: string };
type Row = { address: string; key?: string; enc?: Sealed; createdAt: string; network: "testnet" };

const IDB_NAME = "qvitrn-hedera-wallet";
const IDB_STORE = "keys";
const WRAP_ID = "wrap-v1";

function b64(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function unb64(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function openIdb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbGet(db: IDBDatabase, id: string): Promise<unknown> {
  return new Promise((resolve) => {
    const req = db.transaction(IDB_STORE, "readonly").objectStore(IDB_STORE).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(undefined);
  });
}

function idbPut(db: IDBDatabase, id: string, value: unknown): Promise<boolean> {
  return new Promise((resolve) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(value, id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}

let wrapPromise: Promise<CryptoKey | null> | null = null;

/** The non-extractable wrapping key for this browser, created once. Null if the browser cannot keep one. */
function wrapKey(): Promise<CryptoKey | null> {
  wrapPromise ??= (async () => {
    if (typeof crypto === "undefined" || !crypto.subtle) return null;
    const db = await openIdb();
    if (!db) return null;
    const existing = await idbGet(db, WRAP_ID);
    if (existing && typeof existing === "object") return existing as CryptoKey;
    const created = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    return (await idbPut(db, WRAP_ID, created)) ? created : null;
  })().catch(() => null);
  return wrapPromise;
}

async function sealSecret(secret: string): Promise<Sealed | null> {
  const key = await wrapKey();
  if (!key) return null;
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(secret)));
  return { iv: b64(iv), ct: b64(ct) };
}

async function openSecret(sealed: Sealed): Promise<string | null> {
  const key = await wrapKey();
  if (!key) return null;
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(sealed.iv) }, key, unb64(sealed.ct));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

/** Ask the person before the browser wallet signs anything. */
function approve(text: string): boolean {
  if (typeof window === "undefined" || typeof window.confirm !== "function") return false;
  return window.confirm(`Q-VITRN browser wallet (Hedera testnet)\n\n${text}\n\nApprove?`);
}

function printable(bytes: Uint8Array | string): string {
  const text = typeof bytes === "string" ? bytes : new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  return text.length > 600 ? `${text.slice(0, 600)}…` : text;
}

function tinybarsFromWei(value: string | undefined): string {
  if (!value) return "0";
  try {
    const wei = BigInt(value);
    const tinybar = wei / 10_000_000_000n;
    return `${tinybar / 100_000_000n}.${(tinybar % 100_000_000n).toString().padStart(8, "0")}`;
  } catch {
    return "unknown";
  }
}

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
      if (Array.isArray(parsed)) rows = parsed.filter((row) => row?.address && (row?.key || row?.enc));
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
  const enc = await sealSecret(fresh.privateKey);
  const rows = readRows();
  // Plain storage only when this browser has no IndexedDB / WebCrypto (rare); it is migrated later.
  rows.push(enc ? { address, enc, createdAt: new Date().toISOString(), network: "testnet" } : { address, key: fresh.privateKey, createdAt: new Date().toISOString(), network: "testnet" });
  writeRows(rows);
  setActive(address);
  return address;
}

/** Decrypt one row's key; move a legacy plain key into encrypted storage. */
async function rowKey(row: Row): Promise<string> {
  if (row.enc) {
    const key = await openSecret(row.enc);
    if (!key) throw new Error("This browser lost the wallet key store, so this browser wallet cannot sign.");
    return key;
  }
  if (!row.key) throw new Error("This browser wallet has no key.");
  const enc = await sealSecret(row.key);
  if (enc) {
    const rows = readRows().map((item) => (item.address === row.address ? { address: item.address, enc, createdAt: item.createdAt, network: item.network } : item));
    writeRows(rows);
  }
  return row.key;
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
      await createBrowserWallet();
      rows = readRows();
    }
    row = rows[0];
    if (!row) throw new Error("A browser wallet could not be created.");
    setActive(row.address);
  }
  return new Wallet(await rowKey(row), rpc);
}

/** The raw key is needed only to sign Hedera-native bytes (relay). Stays in the browser. */
export async function browserWalletSignHedera(bodyBytes: Uint8Array): Promise<Uint8Array> {
  if (!approve(`Sign a Hedera testnet transaction prepared by this site (${bodyBytes.length} bytes).`)) {
    throw new Error("You declined to sign.");
  }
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
          if (!approve(`Sign this message as ${wallet.address.toLowerCase()}:\n\n${printable(bytes)}`)) throw new Error("You declined to sign.");
          return wallet.signMessage(bytes);
        }
        case "eth_sendTransaction": {
          const [tx] = params as [{ to?: string; data?: string; value?: string; gas?: string }];
          const selector = typeof tx.data === "string" && tx.data.length >= 10 ? tx.data.slice(0, 10) : "none";
          if (!approve(`Send a Hedera testnet transaction from ${wallet.address.toLowerCase()}\nTo: ${tx.to || "(new contract)"}\nValue: ${tinybarsFromWei(tx.value)} HBAR\nCall: ${selector}\nGas limit: ${tx.gas ? BigInt(tx.gas).toString() : "1000000"}`)) {
            throw new Error("You declined the transaction.");
          }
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
