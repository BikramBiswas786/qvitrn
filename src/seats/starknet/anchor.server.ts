/**
 * The only place the Starknet desk key signs. Starknet Sepolia only.
 * Writes `approve(desk, value)` on the Sepolia QVUSD rail once per record value, so the digest
 * and its post-quantum binding are readable in the Approval events. No token is transferred.
 * This module must not import Midnight or Hedera code.
 */
import {
  DEFAULT_ACCOUNT_ADDRESS,
  DEFAULT_MAX_FEE_STRK,
  DEFAULT_RPC_URL,
  ENV,
  RECORD_CONTRACT,
  RECORD_ENTRYPOINT,
  SN_SEPOLIA,
  SUBMIT_WAIT_MS,
  VOYAGER_TX,
  friToStrk,
  strkToFri,
} from "./config.mjs";
import { maxFeeFromBounds, withinCap } from "./fees.mjs";
import { u256Calldata } from "./statement.mjs";
import { forgetNonce, markNonceUsed, nextNonce, serializeFor } from "./nonce.server.ts";

type Env = Record<string, string | undefined>;
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type StarknetWrite = {
  ok: boolean;
  tx?: string;
  url?: string;
  pending?: boolean;
  maxFeeStrk?: string;
  capStrk: string;
  detail: string;
};

export function starknetSettings(env: Env = process.env) {
  const rpcUrl = (env[ENV.rpcUrl] ?? "").trim() || DEFAULT_RPC_URL;
  const account = ((env[ENV.accountAddress] ?? "").trim() || DEFAULT_ACCOUNT_ADDRESS).toLowerCase();
  const capText = (env[ENV.maxFeeStrk] ?? "").trim() || DEFAULT_MAX_FEE_STRK;
  const capFri = strkToFri(capText);
  return { rpcUrl, account, capFri, capStrk: capFri ? friToStrk(capFri) : "invalid" };
}

export function keyFromEnv(env: Env = process.env) {
  const key = (env[ENV.privateKey] ?? "").replace(/^0x/i, "").trim().toLowerCase();
  return /^[0-9a-f]{63,64}$/.test(key) ? "0x" + key : "";
}

/** Ask the RPC which chain it serves. Anything but SN_SEPOLIA is refused before a key is touched. */
export async function assertSepolia(rpcUrl: string, fetchImpl: FetchLike = fetch) {
  const response = await fetchImpl(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "starknet_chainId", params: [] }),
  });
  const body = (await response.json().catch(() => null)) as { result?: string } | null;
  const chainId = String(body?.result ?? "").toLowerCase();
  if (chainId !== SN_SEPOLIA) throw new Error(`The Starknet RPC answered chain ${chainId || "unknown"}, not SN_SEPOLIA. Nothing was signed.`);
  return chainId;
}

export function recordCalls(account: string, values: bigint[]) {
  return values.map((value) => ({
    contractAddress: RECORD_CONTRACT,
    entrypoint: RECORD_ENTRYPOINT,
    calldata: [account, ...u256Calldata(value)],
  }));
}

export async function writeStarknetRecord(values: bigint[], env: Env = process.env, fetchImpl: FetchLike = fetch): Promise<StarknetWrite> {
  const settings = starknetSettings(env);
  if (!settings.capFri) {
    return { ok: false, capStrk: settings.capStrk, detail: `${ENV.maxFeeStrk} is not a positive STRK amount. Nothing was submitted.` };
  }
  const key = keyFromEnv(env);
  if (!key) return { ok: false, capStrk: settings.capStrk, detail: `${ENV.privateKey} is not set on the server. Nothing was submitted.` };
  if (!values.length) return { ok: false, capStrk: settings.capStrk, detail: "Nothing to record." };

  await assertSepolia(settings.rpcUrl, fetchImpl);
  const { Account, RpcProvider, constants } = await import("starknet");
  const provider = new RpcProvider({ nodeUrl: settings.rpcUrl, chainId: constants.StarknetChainId.SN_SEPOLIA, specVersion: "0.10.3" });
  const account = new Account({ provider, address: settings.account, signer: key });
  const calls = recordCalls(settings.account, values);
  const capFri = settings.capFri;

  const submitted = await serializeFor(settings.account, async () => {
    let fetched: bigint;
    try {
      fetched = BigInt(await provider.getNonceForAddress(settings.account, "pre_confirmed"));
    } catch {
      fetched = BigInt(await provider.getNonceForAddress(settings.account, "latest"));
    }
    const nonce = nextNonce(settings.account, fetched);
    const estimate = await account.estimateInvokeFee(calls, { nonce, tip: 0n });
    const bound = maxFeeFromBounds(estimate.resourceBounds);
    if (!withinCap(bound, capFri)) {
      return { ok: false as const, bound, detail: `The fee bound ${friToStrk(bound)} STRK is above the cap of ${friToStrk(capFri)} STRK (${ENV.maxFeeStrk}). Nothing was submitted.` };
    }
    try {
      const sent = await account.execute(calls, { nonce, resourceBounds: estimate.resourceBounds, tip: 0n });
      markNonceUsed(settings.account, nonce);
      return { ok: true as const, bound, tx: sent.transaction_hash };
    } catch (error) {
      forgetNonce(settings.account);
      throw error;
    }
  });

  if (!submitted.ok) return { ok: false, capStrk: friToStrk(capFri), maxFeeStrk: friToStrk(submitted.bound), detail: submitted.detail };
  const tx = submitted.tx;
  const url = `${VOYAGER_TX}${tx}`;
  const base = { tx, url, capStrk: friToStrk(capFri), maxFeeStrk: friToStrk(submitted.bound) };
  const receipt = (await Promise.race([
    provider.waitForTransaction(tx, { retryInterval: 3000 }),
    new Promise((resolve) => setTimeout(() => resolve(null), SUBMIT_WAIT_MS)),
  ])) as { execution_status?: string; revert_reason?: string } | null;
  if (!receipt) return { ...base, ok: true, pending: true, detail: "Submitted to Starknet Sepolia. The receipt was not back yet; follow the Voyager link." };
  if (receipt.execution_status && receipt.execution_status !== "SUCCEEDED") {
    return { ...base, ok: false, detail: `Starknet status ${receipt.execution_status}. ${String(receipt.revert_reason ?? "").slice(0, 120)}` };
  }
  return { ...base, ok: true, detail: "Recorded on Starknet Sepolia. No token moved." };
}
