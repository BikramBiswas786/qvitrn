import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { openAccount, sealAccount } from "./backup.ts";
import { cutSuccessor, packSuccessor, successorId, unpackSuccessor, type Successor } from "./successor.ts";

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

export function accountFile(dir: string, account: string, kind: "secret" | "backup" | "receipt" | "successor"): string {
  if (!ACCOUNT.test(account)) throw new Error("bad account");
  const suffix =
    kind === "secret" ? "secret" : kind === "backup" ? "backup.json" : kind === "successor" ? "successor" : "receipt.json";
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

function runCommand(
  command: string,
  args: string[],
  stdin: string,
  env?: NodeJS.ProcessEnv,
): Promise<{ code: number; stdout: string } | null> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value: { code: number; stdout: string } | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "ignore"], env });
    let stdout = "";
    const timer = setTimeout(() => {
      child.kill();
      done(null);
    }, 4000);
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

const SERVICE = "qvitrn-mode1";

function keychainCall(op: "store" | "lookup", account: string, secretHex: string): {
  command: string;
  args: string[];
  stdin: string;
} {
  const hook = process.env.QVITRN_KEYCHAIN;
  if (hook) return { command: hook, args: [op, account], stdin: op === "store" ? secretHex : "" };
  if (process.platform === "darwin") {
    if (op === "store") {
      return { command: "security", args: ["add-generic-password", "-U", "-s", SERVICE, "-a", account, "-w", secretHex], stdin: "" };
    }
    return { command: "security", args: ["find-generic-password", "-s", SERVICE, "-a", account, "-w"], stdin: "" };
  }
  if (process.platform === "win32") {
    const script =
      op === "store"
        ? "$s=[Console]::In.ReadToEnd().Trim(); $v=New-Object Windows.Security.Credentials.PasswordVault; try { $v.Remove(($v.Retrieve('qvitrn-mode1',$env:QVITRN_ACCOUNT))) } catch {}; $v.Add((New-Object Windows.Security.Credentials.PasswordCredential('qvitrn-mode1',$env:QVITRN_ACCOUNT,$s)))"
        : "$v=New-Object Windows.Security.Credentials.PasswordVault; $c=$v.Retrieve('qvitrn-mode1',$env:QVITRN_ACCOUNT); $c.RetrievePassword(); [Console]::Out.Write($c.Password)";
    return {
      command: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-Command", script],
      stdin: op === "store" ? secretHex : "",
    };
  }
  if (op === "store") {
    return { command: "secret-tool", args: ["store", "--label", "qvitrn mode1 next", "service", SERVICE, "account", account], stdin: secretHex };
  }
  return { command: "secret-tool", args: ["lookup", "service", SERVICE, "account", account], stdin: "" };
}

async function keychainWrite(account: string, secretHex: string): Promise<boolean> {
  const call = keychainCall("store", account, secretHex);
  const result = await runCommand(call.command, call.args, call.stdin, { ...process.env, QVITRN_ACCOUNT: account });
  return result !== null && result.code === 0;
}

async function keychainRead(account: string): Promise<string | null> {
  const call = keychainCall("lookup", account, "");
  const result = await runCommand(call.command, call.args, call.stdin, { ...process.env, QVITRN_ACCOUNT: account });
  if (!result || result.code !== 0) return null;
  const value = result.stdout.trim();
  return /^[0-9a-f]{64}$/.test(value) ? value : null;
}

export async function prepareSpendCustody(input: {
  account: string;
  passphrase: string;
  next?: Uint8Array;
  successor?: Successor;
  dir?: string;
}): Promise<CustodyGate & { backup?: string; successorPublicSha256?: string }> {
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
  const successor = input.successor ?? cutSuccessor();
  let successorBytes: Uint8Array;
  try {
    successorBytes = packSuccessor(successor);
  } catch {
    return { ok: false, reason: "The lattice key was not ML-DSA-65. Nothing was stored." };
  }
  const publicSha = successorId(successor.publicKey);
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
    const sealed = await sealAccount({ next: secretHex, successor }, input.passphrase);
    const roundTrip = await openAccount(sealed, input.passphrase);
    const successorHex = Buffer.from(successor.secretKey).toString("hex");
    if (
      roundTrip.next !== secretHex ||
      roundTrip.successor === null ||
      successorId(roundTrip.successor.publicKey) !== publicSha ||
      sealed.includes(secretHex) ||
      sealed.includes(successorHex.slice(0, 64))
    ) {
      return { ok: false, reason: "The backup did not seal. Nothing will be proved." };
    }
    await writePrivate(accountFile(dir, input.account, "backup"), Buffer.from(sealed, "utf8"));
    await writePrivate(accountFile(dir, input.account, "successor"), successorBytes);
    const backupBytes = new Uint8Array(await readFile(accountFile(dir, input.account, "backup")));
    const storedSuccessor = unpackSuccessor(new Uint8Array(await readFile(accountFile(dir, input.account, "successor"))));
    if (
      !same(backupBytes, Buffer.from(sealed)) ||
      !(await modeIsPrivate(accountFile(dir, input.account, "backup"))) ||
      successorId(storedSuccessor.publicKey) !== publicSha
    ) {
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
      successorPublicSha256: publicSha,
    };
    await writePrivate(accountFile(dir, input.account, "receipt"), Buffer.from(JSON.stringify(receipt), "utf8"));
    const check = await confirmCustody(input.account, dir);
    if (!check.verified || check.where !== where) {
      return { ok: false, reason: "The store did not verify. Nothing will be proved." };
    }
    return { ok: true, where, backupSha256: receipt.backupSha256, successorPublicSha256: publicSha, backup: sealed };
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
      successorPublicSha256?: string;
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
    const successorPath = accountFile(dir, account, "successor");
    if (!(await modeIsPrivate(successorPath))) return { verified: false, reason: "The lattice key is not private." };
    const stored = unpackSuccessor(new Uint8Array(await readFile(successorPath)));
    if (successorId(stored.publicKey) !== receipt.successorPublicSha256) {
      return { verified: false, reason: "The lattice key did not match the sealed backup." };
    }
    return {
      verified: true,
      where: receipt.where === "keychain" && (await keychainRead(account)) ? "keychain" : "file",
      reason: "The next secret and the lattice key are stored. A crash before the chain accepts does not freeze the account. There is no recovery if both copies are lost.",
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
    reason: "Hash-locked assets do not move by themselves. The holder spends them to the lattice key sealed with the account. An automatic move would be an upgrade key.",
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
