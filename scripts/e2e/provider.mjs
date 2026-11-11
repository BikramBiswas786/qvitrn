/**
 * EIP-1193 provider for headless E2E runs. It stands in for MetaMask.
 * The key comes from the caller (a fresh key per run). It is never written to disk.
 */
import { createRequire } from "node:module";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { JsonRpcProvider, Wallet } = require("ethers");

export const RPC = "https://testnet.hashio.io/api";

export function makeSigner(privateKeyHex, { rejectSign = false } = {}) {
  const rpc = new JsonRpcProvider(RPC, 296, { staticNetwork: true });
  const wallet = new Wallet(privateKeyHex, rpc);
  const log = [];
  async function handle(method, params = []) {
    log.push(method);
    switch (method) {
      case "eth_requestAccounts":
      case "eth_accounts":
        return [wallet.address.toLowerCase()];
      case "eth_chainId":
        return "0x128";
      case "net_version":
        return "296";
      case "wallet_switchEthereumChain":
      case "wallet_addEthereumChain":
      case "wallet_watchAsset":
        return null;
      case "wallet_requestPermissions":
        return [{ parentCapability: "eth_accounts", caveats: [{ type: "restrictReturnedAccounts", value: [wallet.address.toLowerCase()] }] }];
      case "personal_sign": {
        if (rejectSign) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
        const [msg] = params;
        const bytes = typeof msg === "string" && /^0x[0-9a-fA-F]*$/.test(msg) ? Buffer.from(msg.slice(2), "hex") : msg;
        return wallet.signMessage(bytes);
      }
      case "eth_sendTransaction": {
        if (rejectSign) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
        const [tx] = params;
        const sent = await wallet.sendTransaction({
          to: tx.to,
          data: tx.data,
          value: tx.value ? BigInt(tx.value) : 0n,
          gasLimit: tx.gas ? BigInt(tx.gas) : undefined,
        });
        return sent.hash;
      }
      default:
        return rpc.send(method, params);
    }
  }
  return { wallet, handle, log };
}

/** Script injected before page scripts. Bridges to window.__e2eRequest exposed by Playwright. */
export const INJECT = `(() => {
  const provider = {
    isMetaMask: true,
    request: ({ method, params }) => window.__e2eRequest(method, params ?? []).then((r) => {
      if (r && r.__error) { const e = new Error(r.__error); e.code = r.code; throw e; }
      return r;
    }),
    on() {}, removeListener() {},
  };
  window.ethereum = provider;
  const info = { uuid: "e2e-0000", name: "MetaMask", icon: "data:,", rdns: "io.metamask" };
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }));
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
})();`;

export async function attach(context, signer) {
  await context.exposeBinding("__e2eRequest", async (_src, method, params) => {
    try {
      return await signer.handle(method, params);
    } catch (err) {
      const nested = err?.info?.error?.message || err?.error?.message || err?.reason || "";
      const msg = String(err?.shortMessage ?? err?.message ?? err);
      const text = nested && !msg.includes(String(nested)) ? `${msg}: ${nested}` : msg;
      return { __error: text.slice(0, 400), code: err?.code ?? -32000 };
    }
  });
  await context.addInitScript(INJECT);
}
