import assert from "node:assert/strict";
import test from "node:test";
import { accountFromPhrase, createPreviewWallet } from "./browser-wallet.mjs";

test("a new phrase opens the same Preview address twice", async () => {
  const made = await createPreviewWallet();
  const again = await accountFromPhrase(made.phrase);
  assert.equal(again.address, made.address);
  assert.match(made.address, /^mn_addr_preview1[0-9a-z]+$/);
});

test("a short phrase is refused", async () => {
  await assert.rejects(() => accountFromPhrase("one two three"), /24 words/);
});
