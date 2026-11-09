/** Browser side of /api/onboard: set up a fresh wallet and pay service credit. */
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { fromHex, toHex, utf8 } from "./bytes";
import { sha384Text } from "./hash";
import { onboardMessage, spendMessage, keccakHex } from "./onboard-core.mjs";
import { walletProvider } from "./wallet";

export type GateStatus = {
  evm: string;
  accountId: string;
  exists: boolean;
  hbar: number;
  qvusd: number;
  bound: boolean;
  pkKeccak: string;
  gateNonce: number;
  credit: number;
  onboarded: boolean;
};

const KEY = (evm: string) => `qvitrn.pq65.${evm.toLowerCase()}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The ML-DSA-65 key for this wallet, kept in this browser only (testnet). */
export function pqKeysFor(evm: string): { publicKey: Uint8Array; secretKey: Uint8Array } {
  let seedHex = localStorage.getItem(KEY(evm));
  if (!seedHex || seedHex.length !== 64) {
    seedHex = toHex(crypto.getRandomValues(new Uint8Array(32)));
    localStorage.setItem(KEY(evm), seedHex);
  }
  return ml_dsa65.keygen(fromHex(seedHex));
}

export async function gateStatus(evm: string): Promise<{ status?: GateStatus; nonce?: string | null; ok: boolean; detail?: string }> {
  const res = await fetch(`/api/onboard?evm=${evm.toLowerCase()}`, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
  return (await res.json()) as { status?: GateStatus; nonce?: string | null; ok: boolean; detail?: string };
}

export async function personalSign(evm: string, message: string): Promise<string> {
  const provider = await walletProvider();
  if (!provider?.request) throw new Error("No wallet in this browser. Press “Use a browser wallet” to make a testnet one.");
  try {
    const sig = await provider.request({ method: "personal_sign", params: [`0x${toHex(utf8(message))}`, evm] });
    if (typeof sig !== "string") throw new Error("The wallet did not sign.");
    return sig;
  } catch (err) {
    const code = (err as { code?: number }).code;
    if (code === 4001) throw new Error("You rejected the signature in the wallet. Nothing was sent. Press the button again to retry.");
    throw err;
  }
}

export type OnboardResult = { ok: boolean; detail: string; fundTx?: string; fundSource?: "faucet" | "operator"; faucet?: string; bindTx?: string; sequence?: string; status?: GateStatus; already?: boolean };

/** One-click setup. Safe to press twice: the server never funds an address twice. */
export async function onboardBrowser(evm: string, onStep?: (s: string) => void): Promise<OnboardResult> {
  const e = evm.toLowerCase();
  const keys = pqKeysFor(e);
  for (let attempt = 0; attempt < 4; attempt++) {
    onStep?.("Checking the wallet on the mirror");
    const st = await gateStatus(e);
    if (st.status?.onboarded) {
      if (st.status.pkKeccak && st.status.pkKeccak !== keccakHex(keys.publicKey).replace(/^0x/, "")) {
        return { ok: false, detail: "This wallet was set up in another browser. Its lattice key lives there. Use that browser, or start with a new browser wallet.", status: st.status };
      }
      return { ok: true, already: true, detail: "This wallet is already set up.", status: st.status };
    }
    const nonce = st.nonce ?? "none";
    const message = onboardMessage({ evm: e, nonce, pkKeccak: keccakHex(keys.publicKey) });
    onStep?.("Approve one signature in your wallet (free, no gas)");
    const ecdsaSignature = await personalSign(e, message);
    const signatureHex = toHex(ml_dsa65.sign(utf8(message), keys.secretKey));
    onStep?.("The PQFaucet contract is sending HBAR, QVUSD and service credit (about 20 s)");
    const res = await fetch("/api/onboard", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ evm: e, nonce, ecdsaSignature, publicKeyHex: toHex(keys.publicKey), signatureHex }),
      signal: AbortSignal.timeout(120_000),
    }).catch(() => null);
    const body = res ? ((await res.json().catch(() => ({ ok: false, detail: `HTTP ${res.status}` }))) as OnboardResult & { step?: string }) : { ok: false, detail: "The network timed out.", step: "net" };
    if (body.ok) return body;
    if (res?.status === 409 && /already ran|already running/.test(body.detail)) {
      onStep?.("Setup is finishing on the network; waiting for the mirror");
      await sleep(6000);
      continue;
    }
    if (body.step === "nonce" || body.step === "net") {
      await sleep(1500);
      continue;
    }
    return body;
  }
  return { ok: false, detail: "Setup did not finish after four tries. Wait a minute and press the button again; nothing is sent twice." };
}

export type Payment = { spendTx: string; sequence: string; authHash: string; amount: number; service: string };

/**
 * Pay `amount` QVUSD of gate credit for one exact request. The server reads the gate from a
 * consensus node; when the payment number moved (another tab, mirror lag) it answers with the
 * next number and this re-signs once more with it. Never pays twice: the number is single-use.
 */
export async function payCredit(evm: string, service: string, request: unknown, amount = 1): Promise<Payment> {
  const e = evm.toLowerCase();
  const keys = pqKeysFor(e);
  const requestHash = sha384Text(JSON.stringify(request ?? null));
  let hint = 0;
  let last = "";
  // Parallel tabs race for the next payment number; each lost race re-signs, so allow a few rounds.
  for (let attempt = 0; attempt < 12; attempt++) {
    let nonce = hint;
    if (!nonce) {
      const st = await gateStatus(e).catch(() => null);
      nonce = (st?.status?.gateNonce ?? 0) + 1;
    }
    const message = spendMessage({ evm: e, service, amount, nonce, request: requestHash });
    const signatureHex = toHex(ml_dsa65.sign(utf8(message), keys.secretKey));
    const res = await fetch("/api/onboard", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "spend", evm: e, service, amount, nonce, request: requestHash, publicKeyHex: toHex(keys.publicKey), signatureHex }),
      signal: AbortSignal.timeout(90_000),
    }).catch(() => null);
    const body = res
      ? ((await res.json().catch(() => ({ ok: false, detail: `HTTP ${res.status}`, step: "net" }))) as { ok: boolean; detail?: string; step?: string; spendTx?: string; sequence?: string; authHash?: string; expectedNonce?: number })
      : { ok: false, detail: "The network timed out.", step: "net" };
    if (body.ok) return { spendTx: body.spendTx ?? "", sequence: body.sequence ?? "", authHash: body.authHash ?? "", amount, service };
    last = body.detail ?? "payment refused";
    if (typeof body.expectedNonce === "number") hint = body.expectedNonce;
    else {
      const m = /next one is (\d+)/.exec(last);
      hint = m ? Number(m[1]) : 0;
    }
    if (body.step === "nonce" || body.step === "busy" || body.step === "net" || (body.step === "bind" && /not bound|unbound/i.test(last))) {
      await sleep(body.step === "nonce" ? 200 + Math.floor(Math.random() * 400) : Math.min(8000, 2000 + attempt * 1500));
      continue;
    }
    break;
  }
  throw new Error(`Payment: ${last}`);
}

/** Give back credit for a payment whose service then refused. Idempotent on the server. */
export async function refundCredit(evm: string, authHash: string, reason: string): Promise<{ ok: boolean; detail: string; refundSequence?: string; refundCreditTx?: string; already?: boolean }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch("/api/onboard", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "refund", evm: evm.toLowerCase(), authHash, reason: reason.slice(0, 160) }),
      signal: AbortSignal.timeout(90_000),
    }).catch(() => null);
    const body = res ? ((await res.json().catch(() => ({ ok: false, detail: `HTTP ${res.status}` }))) as { ok: boolean; detail: string; refundSequence?: string; refundCreditTx?: string; already?: boolean; step?: string }) : { ok: false, detail: "timeout", step: "busy" };
    if (body.ok) return body;
    if (body.step !== "busy" && res?.status !== 503 && res?.status !== 404) return body;
    await sleep(4000);
  }
  return { ok: false, detail: "The refund did not finish. It is safe to retry later; it runs at most once." };
}

/** Free, read-only: would a seal for this account pass the per-account limit right now? */
export async function precheckSeal(payee: string): Promise<void> {
  const res = await fetch("/api/service", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ op: "precheck", payee }),
    signal: AbortSignal.timeout(30_000),
  }).catch(() => null);
  if (!res) return;
  const body = (await res.json().catch(() => null)) as { ok?: boolean; detail?: string } | null;
  if (body && body.ok === false) throw new Error(`Not charged: ${body.detail}`);
}
