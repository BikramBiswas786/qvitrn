import { OPERATOR_ID, TOKEN_ID } from "@/lib/qvitrn/constants";
import { browserWalletProvider, createBrowserWallet, hasBrowserWallet, listBrowserWallets, selectBrowserWallet } from "@/lib/qvitrn/embedded-wallet";

export const ACCOUNT_RE = /^0\.0\.[1-9][0-9]{0,9}$/;
export const EVM_RE = /^0x[0-9a-fA-F]{40}$/;
const KEY = "qvitrn.account";

export function readAccount(): string {
  try {
    const stored = (typeof sessionStorage !== "undefined" ? sessionStorage.getItem(KEY) : null) || (typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null) || "";
    return ACCOUNT_RE.test(stored) ? stored : "";
  } catch {
    return "";
  }
}

/** Remember the connected wallet's Hedera account (this tab and across reloads) and tell open pages. */
export function writeAccount(id: string) {
  try {
    if (ACCOUNT_RE.test(id)) {
      if (typeof sessionStorage !== "undefined") sessionStorage.setItem(KEY, id);
      if (typeof localStorage !== "undefined") localStorage.setItem(KEY, id);
      if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("qvitrn:account", { detail: id }));
    } else {
      if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(KEY);
    }
  } catch {
    // Private mode: the account lasts for this page only.
  }
}

const EVM_KEY = "qvitrn.lastEvm";
export function readLastEvm(): string {
  try {
    const v = localStorage.getItem(EVM_KEY) ?? "";
    return EVM_RE.test(v) ? v.toLowerCase() : "";
  } catch {
    return "";
  }
}
export function writeLastEvm(evm: string) {
  try {
    if (EVM_RE.test(evm)) {
      localStorage.setItem(EVM_KEY, evm.toLowerCase());
      localStorage.removeItem("qvitrn.disconnected");
    } else localStorage.removeItem(EVM_KEY);
  } catch {
    // ignore
  }
}

/** Drop the remembered wallet so the next connect can pick a different account. */
export function forgetWallet() {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(KEY);
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(KEY);
      localStorage.removeItem(EVM_KEY);
      localStorage.setItem("qvitrn.disconnected", "1");
    }
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("qvitrn:account", { detail: "" }));
  } catch {
    // Private mode: there was nothing stored.
  }
}

/**
 * Reconnect without a popup: the browser wallet is local, and MetaMask answers eth_accounts
 * (no prompt) for a site the user already approved. Returns the address or "".
 */
export async function silentReconnect(): Promise<string> {
  if (typeof window === "undefined") return "";
  try {
    if (localStorage.getItem("qvitrn.disconnected") === "1") return "";
  } catch {
    return "";
  }
  const last = readLastEvm();
  if (!last) return "";
  try {
    const provider = await walletProvider();
    if (!provider?.request) return "";
    const accounts = (await provider.request({ method: "eth_accounts" })) as string[] | undefined;
    const hit = accounts?.find((a) => a.toLowerCase() === last);
    return hit ? hit.toLowerCase() : "";
  } catch {
    return "";
  }
}

type RequestProvider = {
  request?: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  isMetaMask?: boolean;
};

type Announced = { info?: { name?: string; rdns?: string }; provider?: RequestProvider };

function label(info?: { name?: string; rdns?: string }) {
  return `${info?.rdns ?? ""} ${info?.name ?? ""}`.toLowerCase();
}

async function announced(): Promise<Announced[]> {
  const found: Announced[] = [];
  const onAnnounce = (event: Event) => {
    const detail = (event as CustomEvent<Announced>).detail;
    if (detail?.provider?.request) found.push(detail);
  };
  window.addEventListener("eip6963:announceProvider", onAnnounce);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  await new Promise((resolve) => setTimeout(resolve, 400));
  window.removeEventListener("eip6963:announceProvider", onAnnounce);
  return found;
}

async function firstAddress(provider: RequestProvider | undefined): Promise<string | null> {
  if (!provider?.request) return null;
  const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[] | undefined;
  return accounts?.find((item) => EVM_RE.test(item)) ?? null;
}

export async function signPayment(message: string): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const provider = await walletProvider();
  if (!provider?.request) return null;
  const account = await firstAddress(provider);
  if (!account) return null;
  const signature = await provider.request({ method: "personal_sign", params: [message, account] });
  return typeof signature === "string" ? signature : null;
}

const MODE_KEY = "qvitrn.walletMode";
export type WalletMode = "metamask" | "browser";

export function walletMode(): WalletMode {
  try {
    return localStorage.getItem(MODE_KEY) === "browser" ? "browser" : "metamask";
  } catch {
    return "metamask";
  }
}

export function setWalletMode(mode: WalletMode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Private mode: the choice lasts for this page only.
  }
}

export async function metaMaskInstalled(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const list = await announced();
  if (list.some((item) => /metamask/.test(label(item.info)))) return true;
  return Boolean((window as Window & { ethereum?: RequestProvider }).ethereum?.isMetaMask);
}

/** Connect the active browser wallet. The first call creates one. Later calls reuse it. */
export async function tryBrowserWallet(): Promise<string | null> {
  setWalletMode("browser");
  if (!hasBrowserWallet()) await createBrowserWallet();
  return firstAddress(browserWalletProvider());
}

/** Add another browser wallet and switch to it. Earlier wallets stay in this browser. */
export async function tryNewBrowserWallet(): Promise<string | null> {
  setWalletMode("browser");
  await createBrowserWallet();
  return firstAddress(browserWalletProvider());
}

/** Switch back to a browser wallet this browser already created. */
export async function trySelectBrowserWallet(address: string): Promise<string | null> {
  setWalletMode("browser");
  if (!selectBrowserWallet(address)) return null;
  return firstAddress(browserWalletProvider());
}

export function savedBrowserWallets(): string[] {
  return listBrowserWallets();
}

export async function tryMetaMask(forcePicker = false): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const list = await announced();
  const match = list.find((item) => /metamask/.test(label(item.info)));
  const ethereum = (window as Window & { ethereum?: RequestProvider }).ethereum;
  const provider = match?.provider ?? (ethereum?.isMetaMask ? ethereum : undefined);
  if (forcePicker && provider?.request) {
    try {
      await provider.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
    } catch {
      return null;
    }
  }
  if (match) return firstAddress(match.provider);
  if (ethereum?.isMetaMask) return firstAddress(ethereum);
  return null;
}

const HEDERA_TESTNET = {
  chainId: "0x128",
  chainName: "Hedera Testnet",
  nativeCurrency: { name: "HBAR", symbol: "HBAR", decimals: 18 },
  rpcUrls: ["https://testnet.hashio.io/api"],
  blockExplorerUrls: ["https://hashscan.io/testnet"],
};

export async function walletProvider(): Promise<RequestProvider | null> {
  if (typeof window === "undefined") return null;
  if (walletMode() === "browser") return browserWalletProvider();
  const list = await announced();
  const match = list.find((item) => /metamask/.test(label(item.info)));
  const ethereum = (window as Window & { ethereum?: RequestProvider }).ethereum;
  return match?.provider ?? (ethereum?.isMetaMask ? ethereum : null) ?? (hasBrowserWallet() ? browserWalletProvider() : null);
}

export async function claimWithMetaMask(
  contractEvm: string,
  sigHashHex: string,
): Promise<{ ok: boolean; hash: string; detail: string }> {
  const provider = await walletProvider();
  if (!provider?.request) {
    return { ok: false, hash: "", detail: "MetaMask is not in this browser. This page will not take a private key." };
  }
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: HEDERA_TESTNET.chainId }] });
  } catch {
    await provider.request({ method: "wallet_addEthereumChain", params: [HEDERA_TESTNET] });
  }
  const from = await firstAddress(provider);
  if (!from) return { ok: false, hash: "", detail: "MetaMask did not return an account." };
  const body = sigHashHex.replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(body)) return { ok: false, hash: "", detail: "The signature hash is not 32 bytes." };
  const hash = await provider.request({
    method: "eth_sendTransaction",
    params: [
      {
        from,
        to: contractEvm,
        data: `0xbd66528a${body}`,
        gas: "0x30d40",
      },
    ],
  });
  return {
    ok: typeof hash === "string",
    hash: typeof hash === "string" ? hash : "",
    detail:
      "The wallet submitted the claim. HashScan shows it after the mirror catches up. A second claim from this address reverts.",
  };
}

export const HTS_PRECOMPILE = "0x0000000000000000000000000000000000000167";
export const TRANSFER_TOKEN_SELECTOR = "0xeca36917";
export const SERVICE_PRICE_QVUSD = 1;
export const OPERATOR_EVM = "0x620b69e63699edf397146d1306e38fc9f289f981";

const HTS_CODES: Record<number, string> = {
  22: "SUCCESS",
  178: "This wallet does not hold enough QVUSD.",
  184: "This wallet is not associated with QVUSD yet. Finish step 2 on /start.",
  15: "The account is missing or not yet created. Finish step 2 on /start.",
};

async function rpcCall(method: string, params: unknown[]): Promise<{ result?: string; error?: { message?: string } }> {
  const res = await fetch(HEDERA_TESTNET.rpcUrls[0], {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return (await res.json()) as { result?: string; error?: { message?: string } };
}

/** Simulate an HTS precompile call; Hedera returns a response code instead of reverting. */
async function simulateHts(from: string, data: string): Promise<{ ok: boolean; detail: string }> {
  try {
    const out = await rpcCall("eth_call", [{ from, to: HTS_PRECOMPILE, data, gas: "0x30d40" }, "latest"]);
    if (typeof out.result !== "string" || out.result.length < 66) return { ok: true, detail: "" };
    const code = Number(BigInt("0x" + out.result.slice(2, 66)));
    if (code === 22) return { ok: true, detail: "" };
    return { ok: false, detail: HTS_CODES[code] ?? `Hedera refused the transfer (code ${code}).` };
  } catch {
    return { ok: true, detail: "" };
  }
}

/** Wait until the relay has a receipt for the hash. */
export async function waitReceipt(hash: string, timeoutMs = 40_000): Promise<{ ok: boolean; status: string }> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const out = (await rpcCall("eth_getTransactionReceipt", [hash])) as { result?: { status?: string } | null };
      const status = (out.result as { status?: string } | null | undefined)?.status;
      if (status) return { ok: status === "0x1", status };
    } catch {
      // keep polling
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  return { ok: false, status: "timeout" };
}

export function entityAddress(id: string): string {
  const [shard, realm, num] = id.split(".").map((part) => BigInt(part));
  const out = new Uint8Array(20);
  const view = new DataView(out.buffer);
  view.setUint32(0, Number(shard));
  view.setUint32(4, Number(realm >> 32n));
  view.setUint32(8, Number(realm & 0xffffffffn));
  view.setUint32(12, Number(num >> 32n));
  view.setUint32(16, Number(num & 0xffffffffn));
  return `0x${Array.from(out, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export function transferTokenCalldata(senderEvm: string, amount = SERVICE_PRICE_QVUSD): string {
  const word = (hex: string) => hex.replace(/^0x/, "").toLowerCase().padStart(64, "0");
  return (
    TRANSFER_TOKEN_SELECTOR +
    word(entityAddress(TOKEN_ID)) +
    word(senderEvm) +
    word(OPERATOR_EVM) +
    amount.toString(16).padStart(64, "0")
  );
}

export async function payServiceWithMetaMask(
  expectedEvm: string,
): Promise<{ ok: boolean; hash: string; detail: string }> {
  const provider = await walletProvider();
  if (!provider?.request) {
    return { ok: false, hash: "", detail: "MetaMask is not in this browser. This page will not take a private key." };
  }
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: HEDERA_TESTNET.chainId }] });
  } catch {
    await provider.request({ method: "wallet_addEthereumChain", params: [HEDERA_TESTNET] });
  }
  const from = await firstAddress(provider);
  if (!from) return { ok: false, hash: "", detail: "MetaMask did not return an account." };
  if (expectedEvm && from.toLowerCase() !== expectedEvm.toLowerCase()) {
    return {
      ok: false,
      hash: "",
      detail: `MetaMask is ${from}. This page is using ${expectedEvm}. Switch accounts, or the payment leaves the wrong wallet.`,
    };
  }
  const data = transferTokenCalldata(from, SERVICE_PRICE_QVUSD);
  const sim = await simulateHts(from, data);
  if (!sim.ok) return { ok: false, hash: "", detail: `${sim.detail} Nothing was sent.` };
  const hash = await provider.request({
    method: "eth_sendTransaction",
    params: [{ from, to: HTS_PRECOMPILE, data, gas: "0x1d4c0" }],
  });
  if (typeof hash !== "string") return { ok: false, hash: "", detail: "The wallet did not send the payment." };
  const mined = await waitReceipt(hash);
  if (!mined.ok) {
    return { ok: false, hash, detail: mined.status === "timeout" ? "The payment is still pending. Check HashScan in a minute." : "The payment failed on-chain." };
  }
  return {
    ok: typeof hash === "string",
    hash: typeof hash === "string" ? hash : "",
    detail: `Paid ${SERVICE_PRICE_QVUSD} QVUSD from this account to ${OPERATOR_ID}. The service can open.`,
  };
}
