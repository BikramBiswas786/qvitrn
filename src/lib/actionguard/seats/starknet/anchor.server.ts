/**
 * Starknet Sepolia writes for the Person 2 desk only.
 * This module must not import Midnight or Hedera signers.
 */
const STARK_RPC = "https://starknet-sepolia.drpc.org";
const STARK_ADDRESS = "0x00e57e84788fd40d5b49440010964d0452e06825eead73465bb763a2bff5b422";
const STARK_TOKEN = "0x033c092720406ce8e381932464219119ed90cc0bab7a307ee6af8bd3e11421da";

export type StarknetAnchorInput = {
  kind: string;
  seat: string;
  digest: string;
  label: string;
  units: bigint;
  live: boolean;
};

export type StarknetAnchorResult = {
  ok: boolean;
  chain: "starknet";
  kind: string;
  seat: string;
  digest: string;
  detail: string;
  tx?: string;
  url?: string;
  dryRun?: boolean;
};

export async function anchorStarknet(input: StarknetAnchorInput): Promise<StarknetAnchorResult> {
  const base = { chain: "starknet" as const, kind: input.kind, seat: input.seat, digest: input.digest };
  if (!input.live) {
    return {
      ...base,
      ok: true,
      dryRun: true,
      detail: `Dry run on Starknet Sepolia for ${input.label}. The desk account was not asked to submit.`,
    };
  }
  const key = (process.env.STARKNET_PRIVATE_KEY ?? "").replace(/^0x/, "").trim();
  if (!/^[0-9a-f]{63,64}$/.test(key)) {
    return { ...base, ok: false, detail: "Starknet key is not set on the server. The desk account would have signed this. Nothing was submitted." };
  }
  const { Account, RpcProvider, cairo } = await import("starknet");
  const { keccak } = await import("@scure/starknet");
  const provider = new RpcProvider({ nodeUrl: STARK_RPC, specVersion: "0.10.3", blockIdentifier: "latest" });
  const account = new Account({ provider, address: STARK_ADDRESS, signer: "0x" + key });
  const hash = keccak(new TextEncoder().encode(`${input.digest}:${input.seat}:${input.label}:${input.units.toString()}`));
  const n0 = typeof hash === "bigint" ? hash : BigInt("0x" + Buffer.from(hash).toString("hex"));
  let n = n0 % (2n ** 251n - 256n);
  if (n < 2n) n = 2n;
  const recipient = "0x" + n.toString(16);
  const sent = await account.execute({ contractAddress: STARK_TOKEN, entrypoint: "transfer", calldata: [recipient, cairo.uint256(input.units)] });
  const done = (await provider.waitForTransaction(sent.transaction_hash)) as { execution_status?: string };
  const url = `https://sepolia.voyager.online/tx/${sent.transaction_hash}`;
  if (done.execution_status && done.execution_status !== "SUCCEEDED") {
    return { ...base, ok: false, tx: sent.transaction_hash, url, detail: `Starknet status ${done.execution_status}.` };
  }
  return {
    ...base,
    ok: true,
    tx: sent.transaction_hash,
    url,
    detail: `The desk account moved ${input.units.toString()} raw unit(s) of the Sepolia QVUSD rail for ${input.label}. This is not the Hedera token and not mainnet.`,
  };
}
