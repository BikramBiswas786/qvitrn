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
  isHashPack?: boolean;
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

export async function tryHashPack(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const list = await announced();
  const match = list.find((item) => /hashpack/.test(label(item.info)));
  const browser = window as Window & { hashpack?: RequestProvider; ethereum?: RequestProvider };
  const ethereum = browser.ethereum;
  const provider = match?.provider ?? browser.hashpack ?? (ethereum?.isHashPack ? ethereum : undefined);
  if (!provider?.request) return null;
  const address = await firstAddress(provider).catch(() => null);
  if (address) return address;
  for (const method of ["hedera_getAccountInfo", "hashpack_getAccountId"]) {
    try {
      const result = await provider.request({ method });
      const id = accountFrom(result);
      if (id) return id;
    } catch {
      continue;
    }
  }
  return null;
}

function accountFrom(result: unknown): string | null {
  if (typeof result === "string" && (ACCOUNT_RE.test(result) || EVM_RE.test(result))) return result;
  if (!result || typeof result !== "object") return null;
  const record = result as { accountId?: unknown; account?: unknown; id?: unknown };
  for (const value of [record.accountId, record.account, record.id]) {
    if (typeof value === "string" && (ACCOUNT_RE.test(value) || EVM_RE.test(value))) return value;
  }
  return null;
}

export async function signPayment(message: string): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const list = await announced();
  const match = list.find((item) => /metamask|hashpack/.test(label(item.info)));
  const provider = match?.provider ?? (window as Window & { ethereum?: RequestProvider }).ethereum;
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
  if (ethereum?.isMetaMask && !ethereum.isHashPack) return firstAddress(ethereum);
  return null;
}
