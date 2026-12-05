import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openAccount } from "./backup.ts";
import { prepareSpendCustody } from "./custody.ts";
import { authorizeExit, cutSuccessor, successorId } from "./successor.ts";

test("only the holder can aim the exit at the lattice key sealed now", () => {
  const successor = cutSuccessor();
  const destination = successorId(successor.publicKey);
  const other = cutSuccessor();
  assert.equal(authorizeExit({ automatic: true, holderOpensCurrentLock: true, successor, destinationSha256: destination }).authorized, false);
  assert.equal(authorizeExit({ automatic: false, holderOpensCurrentLock: false, successor, destinationSha256: destination }).authorized, false);
  assert.equal(
    authorizeExit({ automatic: false, holderOpensCurrentLock: true, successor, destinationSha256: successorId(other.publicKey) }).authorized,
    false,
  );
  const exit = authorizeExit({ automatic: false, holderOpensCurrentLock: true, successor, destinationSha256: destination });
  assert.equal(exit.authorized, true);
  assert.match(exit.reason, /opcode/);
});

test("the sealed backup keeps the same lattice key", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qvitrn-exit-"));
  try {
    const gate = await prepareSpendCustody({ account: "account-a", passphrase: "desktop-user", dir });
    assert.equal(gate.ok, true);
    if (!gate.ok || !gate.backup || !gate.successorPublicSha256) return;
    const opened = await openAccount(gate.backup, "desktop-user");
    assert.equal(opened.successor !== null && successorId(opened.successor.publicKey), gate.successorPublicSha256);
    const receipt = await readFile(join(dir, "account-a.receipt.json"), "utf8");
    const successorFile = await readFile(join(dir, "account-a.successor"));
    assert.equal(receipt.includes(Buffer.from(successorFile.subarray(1952)).toString("hex").slice(0, 32)), false);
    const again = await prepareSpendCustody({
      account: "account-a",
      passphrase: "desktop-user",
      dir,
      next: Buffer.from(opened.next, "hex"),
      successor: opened.successor ?? undefined,
    });
    assert.equal(again.ok && again.successorPublicSha256, gate.successorPublicSha256);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
