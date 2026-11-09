import { OPERATOR_ID, TOKEN_ID } from "@/lib/qvitrn/constants";

export const ACCOUNT_RE = /^0\.0\.[1-9][0-9]{0,9}$/;
export const EVM_RE = /^0x[0-9a-fA-F]{40}$/;
const KEY = "qvitrn.account";

export function readAccount(): string {
  if (typeof sessionStorage === "undefined") return "";
  const stored = sessionStorage.getItem(KEY) ?? "";
  return ACCOUNT_RE.test(stored) ? stored : "";
}

export function writeAccount(id: string) {
  if (typeof sessionStorage === "undefined") return;
  if (ACCOUNT_RE.test(id)) sessionStorage.setItem(KEY, id);
  else sessionStorage.removeItem(KEY);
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
  const list = await announced();
  const match = list.find((item) => /metamask/.test(label(item.info)));
  const ethereum = (window as Window & { ethereum?: RequestProvider }).ethereum;
  const provider = match?.provider ?? (ethereum?.isMetaMask ? ethereum : undefined);
  if (!provider?.request) return null;
  const account = await firstAddress(provider);
  if (!account) return null;
  const signature = await provider.request({ method: "personal_sign", params: [message, account] });
  return typeof signature === "string" ? signature : null;
}

export async function tryMetaMask(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const list = await announced();
  const match = list.find((item) => /metamask/.test(label(item.info)));
  if (match) return firstAddress(match.provider);
  const ethereum = (window as Window & { ethereum?: RequestProvider }).ethereum;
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

async function walletProvider(): Promise<RequestProvider | null> {
  if (typeof window === "undefined") return null;
  const list = await announced();
  const match = list.find((item) => /metamask/.test(label(item.info)));
  const ethereum = (window as Window & { ethereum?: RequestProvider }).ethereum;
  return match?.provider ?? (ethereum?.isMetaMask ? ethereum : null) ?? null;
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
        gas: "0x16e360",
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
  const hash = await provider.request({
    method: "eth_sendTransaction",
    params: [
      {
        from,
        to: HTS_PRECOMPILE,
        data: transferTokenCalldata(from, SERVICE_PRICE_QVUSD),
        gas: "0x61a80",
      },
    ],
  });
  return {
    ok: typeof hash === "string",
    hash: typeof hash === "string" ? hash : "",
    detail: `Paid ${SERVICE_PRICE_QVUSD} QVUSD from this account to ${OPERATOR_ID}. The service can open.`,
  };
}
