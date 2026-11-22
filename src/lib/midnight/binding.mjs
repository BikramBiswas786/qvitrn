/**
 * Four objects this seat used to call a seal. They are not the same object.
 * Preview demo only. Not production Action Guard, not membership enforcement,
 * not customer recovery, and not an audited cryptographic system.
 */

export const BINDING_VERSION = "qvitrn/midnight-binding@1";

export const ARTIFACTS = [
  {
    id: "browser-receipt",
    name: "Browser receipt",
    checks: "ML-DSA-65, SLH-DSA-SHA2-128s, ML-KEM-768 wrap, WOTS-SHA256 chain.",
    where: "This browser. The KEM secret dies with the tab.",
    doesNot: "Not a Midnight transaction. Not transaction authorization.",
  },
  {
    id: "statement-field",
    name: "Statement field",
    checks: "SHA-256 of domain qvitrn/midnight-epoch@1 plus the length-prefixed message, both keys, both signatures, and the KEM objects.",
    where: "A field inside the browser receipt.",
    doesNot: "Not the file hash. Not what the Compact cell stores.",
  },
  {
    id: "file-hash",
    name: "File-hash commitment",
    checks: "SHA-256 of the whole public receipt file. JSON.stringify, no extra space, no trailing newline.",
    where: "Cell 5a43a086757f481bbc84e1a3b7727ca8156ce3f660c777ccdc2a0559e112d0ac. commit stores the 32 bytes it is given.",
    doesNot: "commit stores the 32 bytes it is given. It does not parse the JSON and does not check ML-DSA or SLH-DSA.",
  },
  {
    id: "transfer",
    name: "tNIGHT transfer",
    checks: "The wallet authorizes one unshielded self-transfer and pays DUST.",
    where: "A native Preview extrinsic.",
    doesNot: "Not the receipt. It does not carry the file and it does not verify a signature.",
  },
  {
    id: "hash-bind",
    name: "In-circuit binding",
    checks: "The circuit computes SHA-256 of the domain, the file hash, and the statement, then stores that result. A mismatched pair is rejected.",
    where: "Cell 7cd89f0a37bd8e6b336317079a0803f7f2b8bbd3a3b5f18f78526bed82cf8a3a. Call e8e9d54e…2566, block 221107. Source bind-hash.compact.",
    doesNot: "Not a signature check. Not ML-DSA. Not SLH-DSA. Not transaction authorization.",
  },
  {
    id: "ed25519-bind",
    name: "Classical Ed25519 check",
    checks: "Deployed / proof not completed. One Ed25519 signature over the binding. This is a classical signature, not a post-quantum check.",
    where: "seal-bind.compact. Compact has this verifier. It does not have an ML-DSA or SLH-DSA verifier.",
    doesNot: "Compiled and a cell is deployed. The prove needs more than 4 GB, so this seat has not completed that call. Not post-quantum transaction authorization.",
  },
];

export { CLAIM } from "./workflow.mjs";

export const DEMO_LIMIT = "Midnight Preview technical demo. Not production Action Guard. Not deployed membership enforcement. Not customer recovery. Not audited cryptographic infrastructure.";
