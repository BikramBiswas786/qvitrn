import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { openBackup, sealBackup } from "./backup.ts";

export type CustodyWhere = "keychain" | "file";

export type CustodyGate =
  | { ok: true; where: CustodyWhere; backupSha256: string }
  | { ok: false; reason: string };

const ACCOUNT = /^[A-Za-z0-9-]{1,32}$/;

export function custodyDir(): string {
  return process.env.QVITRN_CUSTODY_DIR || join(homedir(), ".qvitrn", "mode1");
}

export function generateNextSecret(): Uint8Array {
  const next = randomBytes(32);
  if (next.every((byte) => byte === 0)) next[0] = 1;
  return next;
}

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function same(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function accountFile(dir: string, account: string, kind: "secret" | "backup" | "receipt"): string {
  if (!ACCOUNT.test(account)) throw new Error("bad account");
  const suffix = kind === "secret" ? "secret" : kind === "backup" ? "backup.json" : "receipt.json";
  return join(dir, `${account}.${suffix}`);
}

async function writePrivate(path: string, data: Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await chmod(dirname(path), 0o700);
  const tmp = `${path}.tmp`;
  const handle = await open(tmp, "w", 0o600);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await chmod(tmp, 0o600);
  await rename(tmp, path);
  await chmod(path, 0o600);
  const info = await stat(path);
  if ((info.mode & 0o077) !== 0) throw new Error("mode");
  const dir = await open(dirname(path), "r");
  try {
    await dir.sync();
  } finally {
    await dir.close();
  }
}

async function modeIsPrivate(path: string): Promise<boolean> {
  try {
    const info = await stat(path);
    return (info.mode & 0o077) === 0;
  } catch {
    return false;
  }
}

function runSecretTool(args: string[], stdin: string): Promise<{ code: number; stdout: string } | null> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value: { code: number; stdout: string } | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const child = spawn("secret-tool", args, { stdio: ["pipe", "pipe", "ignore"] });
    let stdout = "";
    const timer = setTimeout(() => {
      child.kill();
      done(null);
    }, 2000);
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.on("error", () => {
      clearTimeout(timer);
      done(null);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ code: code ?? 1, stdout });
    });
    child.stdin?.end(stdin);
  });
}

async function keychainWrite(account: string, secretHex: string): Promise<boolean> {
  const result = await runSecretTool(
    ["store", "--label", "qvitrn mode1 next", "service", "qvitrn-mode1", "account", account],
    secretHex,
  );
  return result !== null && result.code === 0;
}

async function keychainRead(account: string): Promise<string | null> {
  const result = await runSecretTool(["lookup", "service", "qvitrn-mode1", "account", account], "");
  if (!result || result.code !== 0) return null;
  const value = result.stdout.trim();
  return /^[0-9a-f]{64}$/.test(value) ? value : null;
}

export async function prepareSpendCustody(input: {
  account: string;
  passphrase: string;
  next?: Uint8Array;
  dir?: string;
}): Promise<CustodyGate & { backup?: string }> {
  if (!ACCOUNT.test(input.account)) {
    return { ok: false, reason: "The account name was refused. Nothing was stored." };
  }
  if (input.passphrase.trim().length < 8) {
    return { ok: false, reason: "Use at least 8 characters. Nothing was proved." };
  }
  const next = input.next ?? generateNextSecret();
  if (next.length !== 32 || next.every((byte) => byte === 0)) {
    return { ok: false, reason: "The next secret was empty. Nothing was stored." };
  }
  const dir = input.dir ?? custodyDir();
  const secretHex = hex(next);
  let where: CustodyWhere = "file";
  try {
    if (await keychainWrite(input.account, secretHex)) {
      const opened = await keychainRead(input.account);
      if (opened === secretHex) {
        where = "keychain";
        await rm(accountFile(dir, input.account, "secret"), { force: true });
      }
    }
    if (where !== "keychain") {
      await writePrivate(accountFile(dir, input.account, "secret"), Buffer.from(secretHex, "utf8"));
      const back = (await readFile(accountFile(dir, input.account, "secret"), "utf8")).trim();
      if (back !== secretHex || !(await modeIsPrivate(accountFile(dir, input.account, "secret")))) {
        return { ok: false, reason: "The next secret did not stay in the private file. Nothing will be proved." };
      }
    }
    const sealed = await sealBackup(secretHex, input.passphrase);
    const roundTrip = await openBackup(sealed, input.passphrase);
    if (roundTrip !== secretHex || sealed.includes(secretHex)) {
      return { ok: false, reason: "The backup did not seal. Nothing will be proved." };
    }
    await writePrivate(accountFile(dir, input.account, "backup"), Buffer.from(sealed, "utf8"));
    const backupBytes = new Uint8Array(await readFile(accountFile(dir, input.account, "backup")));
    if (!same(backupBytes, Buffer.from(sealed)) || !(await modeIsPrivate(accountFile(dir, input.account, "backup")))) {
      return { ok: false, reason: "The backup file was not private. Nothing will be proved." };
    }
    const receipt = {
      v: 1,
      account: input.account,
      where,
      phase: "armed",
      chainAccepted: false,
      secretSha256: sha256(Buffer.from(secretHex, "utf8")),
      backupSha256: sha256(backupBytes),
    };
    await writePrivate(accountFile(dir, input.account, "receipt"), Buffer.from(JSON.stringify(receipt), "utf8"));
    const check = await confirmCustody(input.account, dir);
    if (!check.verified || check.where !== where) {
      return { ok: false, reason: "The store did not verify. Nothing will be proved." };
    }
    return { ok: true, where, backupSha256: receipt.backupSha256, backup: sealed };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "";
    if (message.includes("at least 8")) {
      return { ok: false, reason: "Use at least 8 characters. Nothing was proved." };
    }
    return { ok: false, reason: "The desktop store failed. Nothing will be proved." };
  }
}

export async function confirmCustody(account: string, dir = custodyDir()): Promise<{
  verified: boolean;
  where?: CustodyWhere;
  reason: string;
}> {
  if (!ACCOUNT.test(account)) return { verified: false, reason: "The desktop gate is not sealed." };
  try {
    const receipt = JSON.parse(await readFile(accountFile(dir, account, "receipt"), "utf8")) as {
      v?: number;
      account?: string;
      where?: CustodyWhere;
      phase?: string;
      chainAccepted?: boolean;
      secretSha256?: string;
      backupSha256?: string;
    };
    if (receipt.v !== 1 || receipt.account !== account || (receipt.where !== "keychain" && receipt.where !== "file")) {
      return { verified: false, reason: "The desktop gate is not sealed." };
    }
    if (receipt.phase !== "armed" || receipt.chainAccepted !== false) {
      return { verified: false, reason: "The desktop gate is not sealed." };
    }
    if (!(await modeIsPrivate(accountFile(dir, account, "receipt")))) {
      return { verified: false, reason: "The desktop gate is not sealed." };
    }
    const backupPath = accountFile(dir, account, "backup");
    if (!(await modeIsPrivate(backupPath))) return { verified: false, reason: "The backup is not private." };
    const backup = new Uint8Array(await readFile(backupPath));
    if (sha256(backup) !== receipt.backupSha256) return { verified: false, reason: "The backup did not match." };
    let secretHex: string | null = null;
    if (receipt.where === "keychain") secretHex = await keychainRead(account);
    if (!secretHex) {
      const secretPath = accountFile(dir, account, "secret");
      if (!(await modeIsPrivate(secretPath))) return { verified: false, reason: "The next secret is not private." };
      secretHex = (await readFile(secretPath, "utf8")).trim();
    }
    if (!/^[0-9a-f]{64}$/.test(secretHex) || sha256(Buffer.from(secretHex, "utf8")) !== receipt.secretSha256) {
      return { verified: false, reason: "The next secret did not match the sealed backup." };
    }
    if (secretHex === "00".repeat(32)) return { verified: false, reason: "The next secret was empty." };
    return {
      verified: true,
      where: receipt.where === "keychain" && (await keychainRead(account)) ? "keychain" : "file",
      reason: "The next secret is stored and the backup is sealed. A lost copy still freezes the account. There is no recovery.",
    };
  } catch {
    return { verified: false, reason: "The desktop gate is not sealed." };
  }
}

export function accountAfterCrash(input: { nextSecretDurable: boolean; chainAccepted: boolean }): {
  frozen: boolean;
  reason: string;
} {
  if (!input.chainAccepted) {
    return {
      frozen: false,
      reason: "The chain still opens with the current secret. A crash before the transaction is accepted does not freeze the account.",
    };
  }
  if (input.nextSecretDurable) {
    return {
      frozen: false,
      reason: "The chain rotated after the next secret was stored. The account is not frozen.",
    };
  }
  return {
    frozen: true,
    reason: "The chain rotated and the next secret was not stored. The account is frozen. There is no recovery.",
  };
}

export function phoneCanProve(): false {
  return false;
}

export function automaticProfileMove(): { allowed: false; reason: string } {
  return {
    allowed: false,
    reason: "Hash-locked assets do not move themselves onto a lattice contract. The holder spends them out with the current preimage. An automatic move would be an upgrade key.",
  };
}

export function mayBroadcast(gate: {
  ok?: boolean;
  verified?: boolean;
  chainAccepted?: boolean;
  phone?: boolean;
}): boolean {
  if (gate.phone || gate.chainAccepted) return false;
  const armed = gate.verified !== undefined ? gate.verified === true : gate.ok === true;
  if (!armed) return false;
  return accountAfterCrash({ nextSecretDurable: true, chainAccepted: false }).frozen === false;
}

export async function runCustodyCli(argv: string[]): Promise<{ code: number; line: string }> {
  const accountFlag = argv.indexOf("--account");
  const passFlag = argv.indexOf("--passphrase-file");
  const dirFlag = argv.indexOf("--dir");
  const account = accountFlag >= 0 ? argv[accountFlag + 1] : "";
  const dir = dirFlag >= 0 ? argv[dirFlag + 1] : undefined;
  if (argv.includes("--check")) {
    const check = await confirmCustody(account, dir);
    return {
      code: check.verified ? 0 : 2,
      line: JSON.stringify({ verified: check.verified, where: check.where ?? null }),
    };
  }
  const passPath = passFlag >= 0 ? argv[passFlag + 1] : "";
  if (!passPath) return { code: 2, line: JSON.stringify({ ok: false }) };
  const passphrase = (await readFile(passPath, "utf8")).trim();
  const gate = await prepareSpendCustody({ account, passphrase, dir });
  return {
    code: gate.ok ? 0 : 2,
    line: JSON.stringify(gate.ok ? { ok: true, where: gate.where } : { ok: false }),
  };
}
