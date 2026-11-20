/**
 * Submit a system.remarkWithEvent extrinsic on Midnight Preview so the full
 * JSON payload appears in the call arguments on Subscan (equivalent to Hedera MESSAGE).
 * Uses the desk seed (MIDNIGHT_SEED_HEX). No proof server, no DUST sync.
 */

import { ApiPromise, WsProvider } from "@polkadot/api";
import { Keyring } from "@polkadot/keyring";
import { hexToU8a } from "@polkadot/util";

const RPC_WS = "wss://rpc.preview.midnight.network";

let api: ApiPromise | null = null;

async function getApi(): Promise<ApiPromise> {
  if (api && api.isConnected) return api;
  const provider = new WsProvider(RPC_WS, 20000);
  api = await ApiPromise.create({ provider, noInitWarn: true });
  return api;
}

export async function submitRemark(payload: string): Promise<{ ok: boolean; hash?: string; detail: string; url?: string }> {
  const seedHex = (process.env.MIDNIGHT_SEED_HEX ?? "").replace(/^0x/, "").trim();
  if (!/^[0-9a-fA-F]{64,128}$/.test(seedHex)) {
    return { ok: false, detail: "MIDNIGHT_SEED_HEX is not set or not 32–64 bytes of hex. No remark was submitted. The JSON payload is shown below but is not on-chain." };
  }

  let address = "";
  try {
    const keyring = new Keyring({ type: "sr25519", ss58Format: 42 });
    const seedBytes = hexToU8a(seedHex.length % 2 === 0 ? "0x" + seedHex : seedHex);
    const pair = keyring.addFromSeed(seedBytes.slice(0, 32));
    address = pair.address;

    const connected = await getApi();

    // Always check balance and name the address
    try {
      const account = await connected.query.system.account(pair.address);
      const free = (account as any)?.data?.free;
      if (free && typeof free.toBigInt === "function" && free.toBigInt() === 0n) {
        return {
          ok: false,
          detail: `Fund this address once: ${address} (sr25519 from MIDNIGHT_SEED_HEX). It has zero free balance. After the faucet transfer, every Classic/New/Both/Hybrid/On-chain button returns a real extrinsic with the JSON in the call arguments.`,
        };
      }
    } catch {
      // continue to submit
    }

    const remark = connected.tx.system.remarkWithEvent(payload);
    const hash = await remark.signAndSend(pair, { nonce: -1 });
    const bare = hash.toHex().replace(/^0x/, "").toLowerCase();

    return {
      ok: true,
      hash: bare,
      url: `https://midnight-preview.subscan.io/extrinsic/0x${bare}`,
      detail: `Midnight Preview remarkWithEvent submitted (${payload.length} bytes). The full JSON is in the call arguments on Subscan.`,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message.slice(0, 240) : "Remark submission failed.";
    const addr = address ? ` Address to fund: ${address}.` : "";
    return { ok: false, detail: `Remark failed: ${msg}.${addr} The JSON payload is still shown in the UI.` };
  }
}
