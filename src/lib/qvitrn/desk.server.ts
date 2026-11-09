/**
 * Desk signers. Two Hedera accounts may act as the desk: the operator and the backup desk that
 * 2 of 3 guardians registered on PQFaucet2 and PQSpendGate2 (both also hold the 1-of-2 submit key
 * of the material and side topics). Every desk write tries the operator first and moves to the
 * backup desk when the operator key is missing, rejected, or its account cannot pay.
 */
import { OPERATOR_ID } from "./constants";

type Sdk = typeof import("@hiero-ledger/sdk");
export type Client = InstanceType<Sdk["Client"]>;
export type DeskRole = "operator" | "backup";

const hex64 = (raw: string) => {
  const s = raw.replace(/^0x/, "").trim();
  return s.length > 64 ? s.slice(-64) : s;
};
export function operatorKeyHex(): string {
  return hex64(process.env.HEDERA_OPERATOR_KEY ?? "");
}
export function backupKeyHex(): string {
  return hex64(process.env.HEDERA_BACKUP_DESK_KEY ?? "");
}
export const BACKUP_DESK_ID = (process.env.HEDERA_BACKUP_DESK_ID ?? "").trim();
export const BACKUP_DESK_EVM = "0x71d1b8b513bfb25e0deca429b04b34291cd6058c";
export function operatorConfigured(): boolean {
  return /^[0-9a-fA-F]{64}$/.test(operatorKeyHex());
}
export function backupDeskConfigured(): boolean {
  return /^0\.0\.\d+$/.test(BACKUP_DESK_ID) && /^[0-9a-fA-F]{64}$/.test(backupKeyHex());
}
/** Any desk that can sign right now. */
export function deskReady(): boolean {
  return operatorUsable() || backupDeskConfigured();
}

/** Secret for the desk's own HMACs (nonces, IP tags, stress header): the operator key, else the backup key. Never sent anywhere. */
export function deskSecret(): string {
  return operatorConfigured() ? operatorKeyHex() : backupDeskConfigured() ? backupKeyHex() : "";
}

/** Statuses or errors that mean the signer itself failed (not the contract): move to the backup desk. */
export const KEY_FAILED = /INVALID_SIGNATURE|INSUFFICIENT_PAYER_BALANCE|PAYER_ACCOUNT_NOT_FOUND|ACCOUNT_DELETED|KEY_PREFIX_MISMATCH|INVALID_PAYER|ACCOUNT_EXPIRED|Operator key not loaded|INVALID_PRIVATE_KEY|invalid private key/i;

const g = globalThis as typeof globalThis & { __qvDesk__?: { down: number; why: string; clients: Partial<Record<DeskRole, Client>> } };
const state = (g.__qvDesk__ ??= { down: 0, why: "", clients: {} });

export function markOperatorDown(why: string, ms = 5 * 60_000) {
  state.down = Date.now() + ms;
  state.why = why.slice(0, 160);
}
export function operatorUsable(): boolean {
  return operatorConfigured() && Date.now() > state.down;
}
export function deskHealth() {
  return {
    operator: operatorConfigured() ? (operatorUsable() ? "ok" : `down: ${state.why}`) : "no key loaded",
    backup: backupDeskConfigured() ? BACKUP_DESK_ID : "not configured",
  };
}

export async function deskClient(role: DeskRole): Promise<{ sdk: Sdk; c: Client; role: DeskRole }> {
  const sdk = await import("@hiero-ledger/sdk");
  if (!state.clients[role]) {
    const c = sdk.Client.forTestnet();
    if (role === "operator") {
      if (!operatorConfigured()) throw new Error("Operator key not loaded.");
      c.setOperator(sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID), sdk.PrivateKey.fromStringECDSA(operatorKeyHex()));
    } else {
      if (!backupDeskConfigured()) throw new Error("Backup desk not configured.");
      c.setOperator(sdk.AccountId.fromString(BACKUP_DESK_ID), sdk.PrivateKey.fromStringECDSA(backupKeyHex()));
    }
    c.setDefaultMaxTransactionFee(new sdk.Hbar(5));
    c.setRequestTimeout(30_000);
    state.clients[role] = c;
  }
  return { sdk, c: state.clients[role]!, role };
}

/** The desk to use first: the operator while it works, else the backup desk. */
export async function primaryDesk(): Promise<{ sdk: Sdk; c: Client; role: DeskRole }> {
  if (operatorUsable()) return deskClient("operator");
  return deskClient("backup");
}

/**
 * Run a desk write. `fn` throws on failure or returns a result; `failed(result)` says whether a
 * returned status is a signer failure. On a signer failure with the operator, mark it down and
 * run once more with the backup desk. Callers make `fn` safe to repeat (once-per-ref contracts,
 * fixed transaction ids, or reads before writes).
 */
export async function withDesk<T>(
  fn: (sdk: Sdk, c: Client, role: DeskRole) => Promise<T>,
  opts: { forceBackup?: boolean; failed?: (r: T) => string | null } = {},
): Promise<T & { desk: DeskRole; operatorError?: string }> {
  let operatorError = "";
  if (!opts.forceBackup && operatorUsable()) {
    try {
      const { sdk, c } = await deskClient("operator");
      const r = await fn(sdk, c, "operator");
      const bad = opts.failed?.(r) ?? null;
      if (!bad || !KEY_FAILED.test(bad)) return Object.assign(r as object, { desk: "operator" as const }) as T & { desk: DeskRole };
      operatorError = bad;
    } catch (err) {
      operatorError = err instanceof Error ? err.message.slice(0, 160) : String(err);
      if (!KEY_FAILED.test(operatorError)) throw err;
    }
    markOperatorDown(operatorError);
  } else operatorError = opts.forceBackup ? "forced failover test" : `operator unavailable (${deskHealth().operator})`;
  if (!backupDeskConfigured()) throw new Error(`Operator desk failed (${operatorError}) and no backup desk is configured.`);
  const { sdk, c } = await deskClient("backup");
  const r = await fn(sdk, c, "backup");
  return Object.assign(r as object, { desk: "backup" as const, operatorError }) as T & { desk: DeskRole; operatorError?: string };
}
