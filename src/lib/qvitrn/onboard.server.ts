/**
 * One-click onboarding and the PQ spend gate, server side.
 *
 * Onboard: a brand-new wallet proves control of its EVM address (personal_sign over a
 * desk nonce) and of a fresh ML-DSA-65 key (the same message, lattice-signed). The desk
 * then sends starter HBAR and QVUSD to the EVM alias (Hedera auto-creates the account,
 * auto-association takes the token), binds keccak256(pk) in PQSpendGate, and anchors a
 * receipt on the side topic. Idempotent per address.
 *
 * Spend: the browser lattice-signs one payment line; the desk checks it against the bound
 * key hash and calls PQSpendGate.spend. The EVM cannot verify ML-DSA; the desk does.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { fromHex, toHex, utf8 } from "./bytes";
import { ML_DSA_65, OPERATOR_ID, TOKEN_ID } from "./constants";
import { verifyMlDsa65 } from "./mldsa";
import { recoverPersonalSign } from "./payer";
import { checkNonce, clientIp, countRecentTopicSchema, issueNonce, rateLimit } from "./rate-limit.server";
import {
  gateOnboardCalldata,
  explainGateRevert,
  GATE_EVM,
  GATE_ID,
  GATE_MAX_PER_SPEND,
  gateReadCalldata,
  keccakHex,
  ONBOARD_CREDIT,
  ONBOARD_HBAR,
  ONBOARD_QVUSD,
  ONBOARD_SCHEMA,
  ONBOARD_TOPIC_ID,
  onboardMessage,
  revertReason,
  SPEND_SCHEMA,
  spendCalldata,
  spendMessage,
} from "./onboard-core.mjs";

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
const RPC = "https://testnet.hashio.io/api";
const OPERATOR_EVM = "0x620b69e63699edf397146d1306e38fc9f289f981";
const EVM_RE = /^0x[0-9a-f]{40}$/;
const DAY = 86_400_000;
export const ONBOARD_LIMITS = { perIpPerDay: 4, deskPerDay: 120, spendPerIpPerHour: 240 } as const;
const ONBOARD_MEMO = "qvitrn/onboard@1";

type Ok<T> = { ok: true } & T;
type Fail = { ok: false; status: number; detail: string; step?: string };

function operatorKeyHex(): string {
  const raw = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
  return raw.length > 64 ? raw.slice(-64) : raw;
}

/** Lets a desk-run stress test skip the per-IP window (never the global caps). */
function deskBypass(request: Request): boolean {
  const header = request.headers.get("x-qvitrn-desk") ?? "";
  const key = operatorKeyHex();
  if (!key || !/^[0-9a-f]{64}$/.test(header)) return false;
  const day = new Date().toISOString().slice(0, 10);
  const derived = createHash("sha384").update("q-vitrn/desk-stress@1\n").update(key).digest();
  const want = createHmac("sha256", derived).update(day).digest();
  const got = Buffer.from(header, "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

type SdkClient = import("@hiero-ledger/sdk").Client;
const g = globalThis as typeof globalThis & {
  __qvSdkClient__?: SdkClient;
  __qvOnboardLocks__?: Map<string, number>;
};
const locks: Map<string, number> = (g.__qvOnboardLocks__ ??= new Map());

async function client() {
  const sdk = await import("@hiero-ledger/sdk");
  if (!g.__qvSdkClient__) {
    const hex = operatorKeyHex();
    if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error("Operator key not loaded.");
    const c = sdk.Client.forTestnet();
    c.setOperator(sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID), sdk.PrivateKey.fromStringECDSA(hex));
    c.setDefaultMaxTransactionFee(new sdk.Hbar(5));
    c.setRequestTimeout(20_000);
    g.__qvSdkClient__ = c;
  }
  return { sdk, c: g.__qvSdkClient__ };
}

function lock(id: string, ms = 60_000): boolean {
  const now = Date.now();
  const held = locks.get(id);
  if (held && held > now) return false;
  locks.set(id, now + ms);
  if (locks.size > 5000) for (const [k, v] of locks) if (v < now) locks.delete(k);
  return true;
}
function unlock(id: string) {
  locks.delete(id);
}

async function ethCall(data: string, to: string = GATE_EVM, from = OPERATOR_EVM): Promise<{ ok: boolean; result: string; revert: string }> {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ from, to, data, gas: "0x493e0" }, "latest"] }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json()) as { result?: string; error?: { message?: string; data?: string } };
  if (typeof body.result === "string") return { ok: true, result: body.result, revert: "" };
  return { ok: false, result: "", revert: revertReason(body.error?.data ?? "") || (body.error?.message ?? "eth_call failed") };
}

async function mirrorJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${MIRROR}${path}`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export type WalletStatus = {
  evm: string;
  accountId: string;
  exists: boolean;
  hbar: number;
  qvusd: number;
  keyType: string;
  bound: boolean;
  pkKeccak: string;
  gateNonce: number;
  credit: number;
  onboarded: boolean;
};

export async function walletStatus(evm: string): Promise<WalletStatus> {
  const e = evm.toLowerCase();
  const [acct, pk, nonce, creditRead] = await Promise.all([
    mirrorJson<{ account?: string; balance?: { balance?: number; tokens?: { token_id: string; balance: number }[] }; key?: { _type?: string } | null }>(
      `/accounts/${e}?transactions=false`,
    ),
    ethCall(gateReadCalldata("pqKeyOf", e)).catch(() => ({ ok: false, result: "", revert: "" })),
    ethCall(gateReadCalldata("nonceOf", e)).catch(() => ({ ok: false, result: "", revert: "" })),
    ethCall(gateReadCalldata("creditOf", e)).catch(() => ({ ok: false, result: "", revert: "" })),
  ]);
  const accountId = acct?.account ?? "";
  let qvusd = Number(acct?.balance?.tokens?.find((t) => t.token_id === TOKEN_ID)?.balance ?? 0);
  if (accountId && !acct?.balance?.tokens?.length) {
    const tokens = await mirrorJson<{ tokens?: { balance: number }[] }>(`/accounts/${accountId}/tokens?token.id=${TOKEN_ID}&limit=1`);
    qvusd = Number(tokens?.tokens?.[0]?.balance ?? 0);
  }
  const pkKeccak = pk.ok ? pk.result.replace(/^0x/, "").padStart(64, "0") : "";
  const bound = Boolean(pkKeccak && /[1-9a-f]/.test(pkKeccak));
  return {
    evm: e,
    accountId,
    exists: Boolean(accountId),
    hbar: Number(acct?.balance?.balance ?? 0) / 1e8,
    qvusd,
    keyType: acct?.key?._type ?? (accountId ? "ECDSA_SECP256K1 (alias, not yet used)" : ""),
    bound,
    pkKeccak: bound ? pkKeccak : "",
    gateNonce: nonce.ok && nonce.result.length > 2 ? Number(BigInt(nonce.result)) : 0,
    credit: creditRead.ok && creditRead.result.length > 2 ? Number(BigInt(creditRead.result)) : 0,
    onboarded: bound,
  };
}

export function newOnboardNonce(evm: string): string | null {
  return issueNonce("onboard", evm.toLowerCase(), 15 * 60 * 1000);
}

async function anchorSide(message: string): Promise<{ sequence: string; tx: string } | null> {
  try {
    const { sdk, c } = await client();
    const tx = await new sdk.TopicMessageSubmitTransaction().setTopicId(ONBOARD_TOPIC_ID).setMessage(message).execute(c);
    const receipt = await tx.getReceipt(c);
    return { sequence: receipt.topicSequenceNumber?.toString() ?? "", tx: tx.transactionId.toString() };
  } catch {
    return null;
  }
}

async function alreadyFunded(accountId: string): Promise<boolean> {
  if (!accountId) return false;
  const body = await mirrorJson<{ transactions?: { memo_base64?: string; result?: string; name?: string }[] }>(
    `/transactions?account.id=${accountId}&transactiontype=CRYPTOTRANSFER&limit=25&order=asc`,
  );
  const memo = Buffer.from(ONBOARD_MEMO).toString("base64");
  return Boolean(body?.transactions?.some((t) => t.memo_base64 === memo && t.result === "SUCCESS"));
}

export async function onboard(
  request: Request,
  input: { evm?: unknown; nonce?: unknown; ecdsaSignature?: unknown; publicKeyHex?: unknown; signatureHex?: unknown },
): Promise<Ok<Record<string, unknown>> | Fail> {
  const evm = String(input.evm ?? "").toLowerCase();
  const nonce = String(input.nonce ?? "");
  if (!EVM_RE.test(evm)) return { ok: false, status: 400, detail: "Connect a wallet first. The address must look like 0x followed by 40 hex characters." };
  const pk = fromHex(String(input.publicKeyHex ?? ""));
  const sig = fromHex(String(input.signatureHex ?? ""));
  if (pk.length !== ML_DSA_65.publicKeyBytes || sig.length !== ML_DSA_65.signatureBytes) {
    return { ok: false, status: 400, detail: "The page did not send a full ML-DSA-65 key and signature. Reload and try again." };
  }
  const pkKeccak = keccakHex(pk);
  const message = onboardMessage({ evm, nonce, pkKeccak });
  const recovered = recoverPersonalSign(message, String(input.ecdsaSignature ?? ""));
  if (!recovered || recovered.toLowerCase() !== evm) {
    return { ok: false, status: 401, detail: "The wallet signature does not match this address. Approve the signature request in your wallet.", step: "sign" };
  }
  if (!verifyMlDsa65(sig, utf8(message), pk)) {
    return { ok: false, status: 401, detail: "The lattice signature did not verify. Reload the page and try again.", step: "sign" };
  }

  const status = await walletStatus(evm);
  if (status.bound && status.pkKeccak !== pkKeccak) {
    return {
      ok: false,
      status: 409,
      detail: "This wallet is already set up with a different lattice key (another browser?). Use that browser, or bind this key yourself from the wallet.",
      step: "bind",
    };
  }
  // Funding and the gate call run in that order, so a bound key means the wallet was funded.
  if (status.bound) {
    return { ok: true, already: true, status, detail: "This wallet is already set up. Nothing was sent twice." };
  }

  const nonceOk = await checkNonce("onboard", evm, nonce);
  if (!nonceOk.ok) return { ok: false, status: 400, detail: `${nonceOk.detail} The page fetches a new one when you retry.`, step: "nonce" };

  if (!deskBypass(request)) {
    const ip = await rateLimit("onboard-ip", clientIp(request), ONBOARD_LIMITS.perIpPerDay, DAY);
    if (!ip.ok) return { ok: false, status: 429, detail: `${ip.detail} This limit stops one machine from draining the faucet.` };
  }
  const recent = await countRecentTopicSchema(ONBOARD_TOPIC_ID, ONBOARD_SCHEMA);
  if (recent === null) return { ok: false, status: 503, detail: "The mirror did not answer, so the daily cap could not be checked. Try again in a minute." };
  if (recent >= ONBOARD_LIMITS.deskPerDay) {
    return { ok: false, status: 429, detail: `The faucet already set up ${recent} wallets in the last 24 hours (cap ${ONBOARD_LIMITS.deskPerDay}). Try tomorrow.` };
  }
  if (!lock(`onboard:${evm}`, 90_000)) return { ok: false, status: 409, detail: "Setup for this wallet is already running. Wait a few seconds, then refresh." };
  // Shared across instances (Runtime Cache): one funding attempt per address per 10 minutes.
  const once = await rateLimit("onboard-evm", evm, 1, 10 * 60 * 1000);
  if (!once.ok) {
    unlock(`onboard:${evm}`);
    return { ok: false, status: 409, detail: "Setup for this wallet already ran a moment ago. Refresh the page to see the result." };
  }

  try {
    const { sdk, c } = await client();
    let fundTx = "";
    if (!(await alreadyFunded(status.accountId))) {
      const to = sdk.AccountId.fromEvmAddress(0, 0, evm);
      // One atomic transfer: HBAR for fees and a little QVUSD to the wallet (Hedera creates the
      // account from the alias and auto-associates the token), plus the starter credit into the gate.
      const funded = await new sdk.TransferTransaction()
        .addHbarTransfer(OPERATOR_ID, new sdk.Hbar(-ONBOARD_HBAR))
        .addHbarTransfer(to, new sdk.Hbar(ONBOARD_HBAR))
        .addTokenTransfer(TOKEN_ID, OPERATOR_ID, -(ONBOARD_QVUSD + ONBOARD_CREDIT))
        .addTokenTransfer(TOKEN_ID, to, ONBOARD_QVUSD)
        .addTokenTransfer(TOKEN_ID, GATE_ID, ONBOARD_CREDIT)
        .setTransactionMemo(ONBOARD_MEMO)
        .execute(c);
      const r = await funded.getReceipt(c);
      if (r.status.toString() !== "SUCCESS") return { ok: false, status: 502, detail: `Funding returned ${r.status.toString()}.`, step: "fund" };
      fundTx = funded.transactionId.toString();
    }
    let bindTx = "";
    if (!status.bound) {
      const data = gateOnboardCalldata(evm, pkKeccak, ONBOARD_CREDIT);
      const sim = await ethCall(data);
      if (!sim.ok && sim.revert === "bound") {
        return { ok: true, already: true, status, detail: "This wallet is already set up. Nothing was sent twice." };
      }
      if (!sim.ok) return { ok: false, status: 409, detail: explainGateRevert(sim.revert), step: "bind" };
      const bound = await new sdk.ContractExecuteTransaction()
        .setContractId(GATE_ID)
        .setGas(200_000)
        .setFunctionParameters(Buffer.from(data.slice(2), "hex"))
        .execute(c);
      const br = await bound.getReceipt(c);
      if (br.status.toString() !== "SUCCESS") return { ok: false, status: 502, detail: `Key bind returned ${br.status.toString()}.`, step: "bind" };
      bindTx = bound.transactionId.toString();
    }
    const note = JSON.stringify({
      v: ONBOARD_SCHEMA,
      evm,
      pkKeccak,
      sigSha384: createHash("sha384").update(sig).digest("hex"),
      hbar: ONBOARD_HBAR,
      qvusd: ONBOARD_QVUSD,
      credit: ONBOARD_CREDIT,
      gate: GATE_ID,
      fundTx,
      bindTx,
    });
    const anchored = await anchorSide(note);
    const after = await walletStatus(evm);
    return {
      ok: true,
      already: false,
      fundTx,
      bindTx,
      sequence: anchored?.sequence ?? "",
      topicTx: anchored?.tx ?? "",
      topic: ONBOARD_TOPIC_ID,
      status: after,
      detail: `Account ${after.accountId || "(the mirror is catching up)"} is ready: ${ONBOARD_HBAR} HBAR for fees, ${ONBOARD_QVUSD} QVUSD in the wallet and ${ONBOARD_CREDIT} QVUSD of service credit. Your lattice key is bound in the gate.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 200) : "unknown error";
    return { ok: false, status: 502, detail: `The network did not finish setup (${msg}). Press retry; nothing is sent twice.` };
  } finally {
    unlock(`onboard:${evm}`);
  }
}

export async function spend(
  request: Request,
  input: { evm?: unknown; service?: unknown; amount?: unknown; nonce?: unknown; request?: unknown; publicKeyHex?: unknown; signatureHex?: unknown },
): Promise<Ok<Record<string, unknown>> | Fail> {
  const evm = String(input.evm ?? "").toLowerCase();
  const service = String(input.service ?? "");
  const amount = Number(input.amount ?? 1);
  const nonce = Number(input.nonce ?? 0);
  const requestHash = String(input.request ?? "").toLowerCase();
  if (!EVM_RE.test(evm)) return { ok: false, status: 400, detail: "Connect a wallet first." };
  if (!/^[a-z0-9-]{2,32}$/.test(service)) return { ok: false, status: 400, detail: "Unknown service." };
  if (!Number.isInteger(amount) || amount < 1 || amount > GATE_MAX_PER_SPEND) {
    return { ok: false, status: 400, detail: `A payment is 1 to ${GATE_MAX_PER_SPEND} QVUSD.` };
  }
  if (!Number.isInteger(nonce) || nonce < 1) return { ok: false, status: 400, detail: "Payment number is missing." };
  if (!/^[0-9a-f]{96}$/.test(requestHash)) return { ok: false, status: 400, detail: "The request hash must be SHA-384 hex." };
  const pk = fromHex(String(input.publicKeyHex ?? ""));
  const sig = fromHex(String(input.signatureHex ?? ""));
  if (pk.length !== ML_DSA_65.publicKeyBytes || sig.length !== ML_DSA_65.signatureBytes) {
    return { ok: false, status: 400, detail: "Need the ML-DSA-65 key and signature from this browser." };
  }
  const ip = await rateLimit("spend-ip", clientIp(request), deskBypass(request) ? 100_000 : ONBOARD_LIMITS.spendPerIpPerHour, 3_600_000);
  if (!ip.ok) return { ok: false, status: 429, detail: ip.detail };
  const status = await walletStatus(evm);
  if (!status.bound) return { ok: false, status: 409, detail: explainGateRevert("unbound"), step: "bind" };
  const pkKeccak = keccakHex(pk);
  if (pkKeccak !== status.pkKeccak) {
    return { ok: false, status: 401, detail: "This browser's lattice key is not the one bound to the wallet. Use the browser you set up with.", step: "bind" };
  }
  if (nonce !== status.gateNonce + 1) {
    return { ok: false, status: 409, detail: `Payment number ${nonce} is stale; the next one is ${status.gateNonce + 1}. The page retries with the right number.`, step: "nonce" };
  }
  if (status.credit < amount) {
    return { ok: false, status: 402, detail: `Service credit left: ${status.credit} QVUSD. This service costs ${amount}.`, step: "balance" };
  }
  const message = spendMessage({ evm, service, amount, nonce, request: requestHash });
  if (!verifyMlDsa65(sig, utf8(message), pk)) return { ok: false, status: 401, detail: "The lattice signature on this payment did not verify. Nothing was spent.", step: "sign" };
  const authHash = toHex(keccak_256(sig));
  if (!lock(`spend:${evm}`, 45_000)) return { ok: false, status: 409, detail: "Another payment from this wallet is still going through. Wait a moment.", step: "busy" };
  try {
    const data = spendCalldata({ user: evm, amount, service, authHash, nonce });
    const sim = await ethCall(data);
    if (!sim.ok) return { ok: false, status: 409, detail: explainGateRevert(sim.revert), step: "spend" };
    const { sdk, c } = await client();
    const tx = await new sdk.ContractExecuteTransaction()
      .setContractId(GATE_ID)
      .setGas(150_000)
      .setFunctionParameters(Buffer.from(data.slice(2), "hex"))
      .execute(c);
    const r = await tx.getReceipt(c);
    if (r.status.toString() !== "SUCCESS") return { ok: false, status: 502, detail: `The gate returned ${r.status.toString()}.`, step: "spend" };
    const spendTx = tx.transactionId.toString();
    const anchored = await anchorSide(
      JSON.stringify({ v: SPEND_SCHEMA, evm, service, amount, nonce, request: requestHash, pkKeccak, authHash, sigSha384: createHash("sha384").update(sig).digest("hex"), spendTx }),
    );
    return {
      ok: true,
      spendTx,
      authHash,
      nonce,
      amount,
      service,
      sequence: anchored?.sequence ?? "",
      topic: ONBOARD_TOPIC_ID,
      detail: `Paid ${amount} QVUSD for ${service}. The desk checked your ML-DSA-65 signature; the gate checked the key hash, the number and the caps.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 200) : "unknown error";
    return { ok: false, status: 502, detail: `The payment did not go through (${msg}). Press retry.`, step: "spend" };
  } finally {
    unlock(`spend:${evm}`);
  }
}

export const GATE_HONESTY =
  "PQSpendGate holds the QVUSD behind every credit (it refuses credit it cannot back) and enforces the bound key hash, a strictly increasing payment number, one use per authorization, a 5 QVUSD per-payment cap and a 60 QVUSD per-day cap. You can withdraw unspent credit at any time. The EVM cannot verify ML-DSA-65: the desk verifies the lattice signature off-chain before it calls the gate, and the signature hash is in the Spent event and the side-topic receipt. Hedera still moves the token with classical keys.";
