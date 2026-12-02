import assert from "node:assert/strict";
import test from "node:test";
import { assetFamily } from "./assets.mjs";
import { conformanceVector } from "./ledger.mjs";

test("the fungible vector is unchanged by the asset family", () => {
  const vector = conformanceVector();
  assert.equal(vector.bothAccepted, true);
  assert.equal(vector.keyId, "qvitrn:key:28ee7c6989804bc7615606ae61c03c3fd7a6417ffef81c75aefc4d8ea3268e65");
  assert.equal(vector.openingStateHash, "53cad6a56f8dc759caeddf1fa22dca694867becd049a1228a1daafe64cf70746");
  assert.equal(vector.stateHashAfterBoth, "ebf807a8729ac1553963b60f384261f830830a60b5cf7b30f5e4c3c00b751512");
  assert.equal(vector.intents.draw.stateHashAfter, "f9276ac83ff88843e97c9afcafca416455b7138b58d543924012ef70b5bfe602");
});

test("an artist, a lab, and a batch can use the same hybrid rule", () => {
  const family = assetFamily();
  assert.equal(family.enforcement, "application");
  assert.equal(family.chainVerifiesMlDsa65, false);
  assert.equal(family.mainnetEligible, false);
  assert.equal(family.nft.minted, true);
  assert.equal(family.nft.oneSignature, "hybrid_signature");
  assert.equal(family.nft.transferred, true);
  assert.equal(family.data.anchored, true);
  assert.equal(family.data.storesContent, false);
  assert.equal(family.data.contentHash, "ef".repeat(32));
  assert.equal(family.data.rawContent, "content");
  assert.equal(family.data.revoked, true);
  assert.equal(family.sft.issued, true);
  assert.equal(family.sft.paid, true);
  assert.equal(family.sft.buyerBalance, "40");
  assert.equal(family.sft.otherLot, "balance");
  assert.equal(family.isolation.nftSignatureIsNotFungible, true);
  assert.equal(family.isolation.fungibleSignatureIsNotNft, true);
  assert.equal(family.receipt.pq_signature, "verified-by-application");
  assert.equal(family.receipt.chain_account_authorization, "classical");
  assert.equal(family.profiles["qvitrn-token-pretzel-1"].status, "not-implemented");
  assert.equal(family.profiles["qvitrn-token-1"].status, "reference");
});
