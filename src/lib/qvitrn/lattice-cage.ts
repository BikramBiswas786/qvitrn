import { utf8 } from "./bytes";
import { verifyMlDsa65 } from "./mldsa";
import { cageLeaf, cageMessage, CAGE_SCHEMA, signatureHash, toHex } from "./lattice-cage-core.mjs";

export const CAGE_HONESTY =
  "These tokens sit in a Hedera contract with no admin key. The operator ECDSA key cannot transfer them out directly. Tokens leave through one leaf sealed at deployment: recipient, amount, nonce, and keccak256 of an ML-DSA-65 signature. The contract does not verify ML-DSA on-chain; the signature is checked off-chain. The operator chose the sealed leaf, so the lattice signature adds no on-chain protection. A public file holds the signature so anyone can check it. Hedera accounts are still classical. This does not make the base layer post-quantum. A stolen operator key can still move every other account this desk can sign.";

export { CAGE_SCHEMA, cageLeaf, cageMessage, signatureHash };

export function checkCageWitness(input: {
  message: string;
  publicKey: Uint8Array;
  signature: Uint8Array;
  toEvm: string;
  amount: number;
  nonce: string;
  leafHex: string;
}): { ok: true; sigHash: string; leaf: string } | { ok: false; detail: string } {
  if (!verifyMlDsa65(input.signature, utf8(input.message), input.publicKey)) {
    return { ok: false, detail: "ML-DSA-65 verify failed." };
  }
  const sigHash = signatureHash(input.signature);
  const leaf = cageLeaf({
    toEvm: input.toEvm,
    amount: input.amount,
    sigHash,
    nonce: BigInt(input.nonce),
  });
  const got = toHex(leaf);
  const want = input.leafHex.replace(/^0x/, "").toLowerCase();
  if (got !== want) return { ok: false, detail: "Leaf does not match the signature hash." };
  return { ok: true, sigHash: toHex(sigHash), leaf: got };
}
