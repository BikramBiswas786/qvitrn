import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { confirmCustody, generateNextSecret, mayBroadcast, prepareSpendCustody, accountAfterCrash, automaticProfileMove, phoneCanProve } from "./custody.ts";

test("a failed passphrase does not arm a broadcast", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qvitrn-custody-"));
  try {
    const gate = await prepareSpendCustody({
      account: "account-user",
      passphrase: "short",
      dir,
    });
    assert.equal(gate.ok, false);
    assert.equal(mayBroadcast(gate), false);
    assert.equal((await confirmCustody("account-user", dir)).verified, false);
    assert.equal(JSON.stringify(gate).includes("secret"), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the next secret is private and the backup seals before a broadcast is allowed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qvitrn-custody-"));
  try {
    const next = generateNextSecret();
    const gate = await prepareSpendCustody({
      account: "account-user",
      passphrase: "desktop-user",
      next,
      dir,
    });
    assert.equal(gate.ok, true);
    assert.equal(mayBroadcast(gate), true);
    if (!gate.ok) return;
    assert.equal(gate.backup?.includes(Buffer.from(next).toString("hex")), false);
    const secret = await stat(join(dir, "account-user.secret"));
    const backup = await stat(join(dir, "account-user.backup.json"));
    assert.equal(secret.mode & 0o077, 0);
    assert.equal(backup.mode & 0o077, 0);
    const check = await confirmCustody("account-user", dir);
    assert.equal(check.verified, true);
    assert.equal(JSON.stringify(check).includes(Buffer.from(next).toString("hex")), false);
    const raw = await readFile(join(dir, "account-user.backup.json"), "utf8");
    assert.equal(raw.includes(Buffer.from(next).toString("hex")), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a world-readable backup is not a sealed gate", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qvitrn-custody-"));
  try {
    const gate = await prepareSpendCustody({
      account: "account-a",
      passphrase: "desktop-user",
      dir,
    });
    assert.equal(gate.ok, true);
    const { chmod } = await import("node:fs/promises");
    await chmod(join(dir, "account-a.backup.json"), 0o644);
    const check = await confirmCustody("account-a", dir);
    assert.equal(check.verified, false);
    assert.equal(mayBroadcast(check), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a crash before the chain accepts does not freeze the account", () => {
  assert.equal(accountAfterCrash({ nextSecretDurable: true, chainAccepted: false }).frozen, false);
  assert.equal(accountAfterCrash({ nextSecretDurable: false, chainAccepted: false }).frozen, false);
  assert.equal(accountAfterCrash({ nextSecretDurable: true, chainAccepted: true }).frozen, false);
  assert.equal(accountAfterCrash({ nextSecretDurable: false, chainAccepted: true }).frozen, true);
  assert.equal(mayBroadcast({ verified: true, phone: true }), false);
  assert.equal(mayBroadcast({ verified: true, chainAccepted: true }), false);
  assert.equal(phoneCanProve(), false);
  assert.equal(automaticProfileMove().allowed, false);
});

test("the cli status line does not contain the secret", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qvitrn-custody-"));
  const pass = join(dir, "pass");
  await writeFile(pass, "desktop-user\n", { mode: 0o600 });
  const { runCustodyCli } = await import("./custody.ts");
  try {
    const stored = await runCustodyCli(["--account", "account-user", "--passphrase-file", pass, "--dir", dir]);
    assert.equal(stored.code, 0);
    assert.equal(stored.line.includes("desktop-user"), false);
    assert.match(stored.line, /"ok":true/);
    const checked = await runCustodyCli(["--check", "--account", "account-user", "--dir", dir]);
    assert.equal(checked.code, 0);
    assert.equal(checked.line.includes("secret"), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the OS keychain is used when the laptop provides one", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qvitrn-keychain-"));
  const store = join(dir, "chain");
  const hook = join(dir, "keychain.mjs");
  await writeFile(
    hook,
    `#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
const [op, account] = process.argv.slice(2);
const file = process.env.QVITRN_FAKE_KEYCHAIN_FILE;
if (op === "store") {
  writeFileSync(file, account + "\\n" + readFileSync(0, "utf8"));
  process.exit(0);
}
const [saved, secret] = readFileSync(file, "utf8").split("\\n");
if (saved !== account) process.exit(1);
process.stdout.write(secret ?? "");
`,
    { mode: 0o700 },
  );
  const { chmod } = await import("node:fs/promises");
  await chmod(hook, 0o700);
  const previous = process.env.QVITRN_KEYCHAIN;
  const previousFile = process.env.QVITRN_FAKE_KEYCHAIN_FILE;
  process.env.QVITRN_KEYCHAIN = hook;
  process.env.QVITRN_FAKE_KEYCHAIN_FILE = store;
  try {
    const gate = await prepareSpendCustody({
      account: "account-user",
      passphrase: "desktop-user",
      dir,
      next: generateNextSecret(),
    });
    assert.equal(gate.ok, true);
    if (gate.ok) assert.equal(gate.where, "keychain");
    const files = await readdir(dir);
    assert.equal(files.includes("account-user.secret"), false);
    assert.equal(files.includes("account-user.backup.json"), true);
    assert.equal((await confirmCustody("account-user", dir)).where, "keychain");
  } finally {
    if (previous === undefined) delete process.env.QVITRN_KEYCHAIN;
    else process.env.QVITRN_KEYCHAIN = previous;
    if (previousFile === undefined) delete process.env.QVITRN_FAKE_KEYCHAIN_FILE;
    else process.env.QVITRN_FAKE_KEYCHAIN_FILE = previousFile;
    await rm(dir, { recursive: true, force: true });
  }
});
