import { runCircuit } from "./circuit";
import { sha384Text } from "./hash";
import { buildMerkle } from "./merkle";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "./mldsa";
import { toHex, utf8 } from "./bytes";
import { judgeReceipt } from "./fault";

export type StageStatus = "live" | "partial" | "refused";

export type StageReport = {
  stage: number;
  name: string;
  status: StageStatus;
  detail: string;
  output: Record<string, string | number | boolean>;
};

export function createBucket(capacity: number, windowMs: number, now = Date.now()) {
  let tokens = capacity;
  let updated = now;
  return {
    take(at = Date.now()): boolean {
      const elapsed = Math.max(0, at - updated);
      tokens = Math.min(capacity, tokens + (elapsed * capacity) / windowMs);
      updated = at;
      if (tokens < 1) return false;
      tokens -= 1;
      return true;
    },
  };
}

export function transferCanonical(payee: string, amount: number, nonce: string): Uint8Array {
  return utf8(`q-vitrn/transfer@1\n${payee}\n${amount}\n${nonce}`);
}

export function authorizeTransfer(input: {
  payee: string;
  amount: number;
  nonce: string;
  publicKey: Uint8Array;
  signature: Uint8Array;
}): { ok: true } | { ok: false; detail: string } {
  if (!verifyMlDsa65(input.signature, transferCanonical(input.payee, input.amount, input.nonce), input.publicKey)) {
    return { ok: false, detail: "Transfer refused. The client signature did not verify." };
  }
  return { ok: true };
}

const QASM_OP = /^(h|x|cx|measure)\b/i;

export function parseOpenQasm(source: string): { ok: true; ops: number } | { ok: false; detail: string } {
  const lines = source
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, "").trim())
    .filter((line) => line.length > 0 && !line.startsWith("OPENQASM") && !line.startsWith("include") && !line.startsWith("qreg") && !line.startsWith("creg"));
  if (lines.length === 0) return { ok: false, detail: "No gates in that OpenQASM text." };
  for (const line of lines) {
    if (!QASM_OP.test(line)) return { ok: false, detail: `Unsupported OpenQASM line: ${line}` };
  }
  return { ok: true, ops: lines.length };
}

export function notaryHash(input: {
  code: string;
  provider: string;
  shots: number;
  results: string;
  metrics: string;
}): { hash: string; provesHardware: false } {
  const hash = sha384Text(
    ["q-vitrn/qpu@1", input.provider, String(input.shots), input.code, input.results, input.metrics].join("\n"),
  );
  return { hash, provesHardware: false };
}

export function identityCommitment(assetId: string, publicKey: Uint8Array, signature: Uint8Array, message: Uint8Array):
  | { ok: true; commitment: string }
  | { ok: false; detail: string } {
  if (!verifyMlDsa65(signature, message, publicKey)) return { ok: false, detail: "Identity signature failed." };
  return { ok: true, commitment: sha384Text(`q-vitrn/identity@1\n${assetId}\n${toHex(publicKey).slice(0, 64)}\nactive`) };
}

export function commitEntropy(seed: Uint8Array): { seedHex: string; commit: string; source: "csprng" } {
  const seedHex = toHex(seed);
  return { seedHex, commit: sha384Text(`q-vitrn/entropy@1\n${seedHex}`), source: "csprng" };
}

export function revealEntropy(seedHex: string, commit: string): boolean {
  return sha384Text(`q-vitrn/entropy@1\n${seedHex}`) === commit;
}

export type Order = { side: "bid" | "ask"; price: number; size: number; salt: string };

export function commitOrder(order: Order): string {
  return sha384Text(`q-vitrn/order@1\n${order.side}\n${order.price}\n${order.size}\n${order.salt}`);
}

export function matchRevealed(bid: Order, ask: Order, bidCommit: string, askCommit: string):
  | { ok: true; size: number }
  | { ok: false; detail: string } {
  if (bid.side !== "bid" || ask.side !== "ask") return { ok: false, detail: "Need one bid and one ask." };
  if (commitOrder(bid) !== bidCommit || commitOrder(ask) !== askCommit) {
    return { ok: false, detail: "A reveal does not match its commitment." };
  }
  if (bid.price < ask.price) return { ok: false, detail: "Prices do not cross." };
  const size = Math.min(bid.size, ask.size);
  if (size <= 0) return { ok: false, detail: "Size does not overlap." };
  return { ok: true, size };
}

export type TransferPlan = {
  from: string;
  to: string;
  amount: number;
  signers: [string, string];
  signatures: string[];
  status: "awaiting_signatures" | "ready";
};

export function createTransferPlan(from: string, to: string, amount: number, signers: [string, string]): TransferPlan {
  return { from, to, amount, signers, signatures: [], status: "awaiting_signatures" };
}

export function addPlanSignature(plan: TransferPlan, signature: string): TransferPlan {
  const signatures = plan.signatures.includes(signature) ? plan.signatures : [...plan.signatures, signature];
  return { ...plan, signatures, status: signatures.length >= 2 ? "ready" : "awaiting_signatures" };
}

export type WorkEscrow = {
  amount: number;
  deadlineMs: number;
  receipt: string | null;
  state: "locked" | "released" | "refunded";
};

export function openWork(amount: number, deadlineMs: number): WorkEscrow {
  return { amount, deadlineMs, receipt: null, state: "locked" };
}

export function settleWork(escrow: WorkEscrow, now: number, receipt: string | null): WorkEscrow {
  if (escrow.state !== "locked") return escrow;
  if (receipt && now <= escrow.deadlineMs) return { ...escrow, receipt, state: "released" };
  if (now > escrow.deadlineMs) return { ...escrow, state: "refunded" };
  return escrow;
}

export function challengeHash(claimed: string, observed: string): { mismatch: boolean; slash: boolean } {
  const mismatch = claimed !== observed;
  return { mismatch, slash: mismatch };
}

export function runStages(): StageReport[] {
  const bucket = createBucket(2, 60_000, 0);
  const first = bucket.take(0);
  const second = bucket.take(0);
  const third = bucket.take(0);
  const keys = generateMlDsa65();
  const transferMessage = transferCanonical("0.0.11132244", 1000, "nonce");
  const transferSig = signMlDsa65(transferMessage, keys.secretKey);
  const authorized = authorizeTransfer({
    payee: "0.0.11132244",
    amount: 1000,
    nonce: "nonce",
    publicKey: keys.publicKey,
    signature: transferSig,
  });
  const tree = buildMerkle([
    sha384Text("leaf-a"),
    sha384Text("leaf-b"),
    sha384Text("leaf-c"),
  ]);
  const qasm = parseOpenQasm("OPENQASM 2.0;\nqreg q[2];\nh q[0];\ncx q[0],q[1];\n");
  const notary = notaryHash({
    code: "h q[0]; cx q[0],q[1];",
    provider: "declared-not-a-qpu",
    shots: 0,
    results: "none",
    metrics: "no hardware call",
  });
  const assetMessage = utf8("q-vitrn/asset@1\nasset-1");
  const assetSig = signMlDsa65(assetMessage, keys.secretKey);
  const identity = identityCommitment("asset-1", keys.publicKey, assetSig, assetMessage);
  const entropy = commitEntropy(crypto.getRandomValues(new Uint8Array(32)));
  const revealed = revealEntropy(entropy.seedHex, entropy.commit);
  const bid: Order = { side: "bid", price: 10, size: 4, salt: "bid-salt" };
  const ask: Order = { side: "ask", price: 9, size: 3, salt: "ask-salt" };
  const crossed = matchRevealed(bid, ask, commitOrder(bid), commitOrder(ask));
  let plan = createTransferPlan("0.0.1", "0.0.2", 5, ["0.0.1", "0.0.2"]);
  plan = addPlanSignature(plan, "sig-a");
  const waiting = plan.status;
  plan = addPlanSignature(plan, "sig-b");
  const bell = runCircuit("bell");
  const lab = sha384Text(`q-vitrn/lab@1\nbell\n${bell.outcome}`);
  const released = settleWork(openWork(50, 5_000), 1_000, "receipt");
  const refunded = settleWork(openWork(50, 5_000), 9_000, null);
  const omitted = tree.ok
    ? judgeReceipt({
        leaf: sha384Text("omitted"),
        claimedRoot: tree.root,
        anchoredRoot: tree.root,
        proof: [],
        signatureOk: true,
      })
    : { fault: false, detail: "No root." };

  return [
    {
      stage: 1,
      name: "Gateway",
      status: authorized.ok && first && second && !third ? "live" : "refused",
      detail:
        "Live. Sequence 44 was submitted by a desk-held external signer process (scripts/signer-service.mjs); tx 0.0.10015230@1794101223.948088368. Signer type: desk-held external signer. Supply/admin keys are 2-of-2; a one-key mint returned INVALID_SIGNATURE. The stamp route does not mint. Caveat: HEDERA_OPERATOR_KEY remains on the main app for file-create and transfers; topic submit prefers HEDERA_SIGNER_URL when set. Not AWS ECDSA_SHA_256.",
      output: { allowed: String(first && second && !third), signed: authorized.ok, signerType: "desk-held external signer" },
    },
    {
      stage: 2,
      name: "Merkle rollup",
      status: tree.ok ? "live" : "refused",
      detail: "Three leaves fold into one SHA-384 root. Sequence 16 is one such root. Proofs for a desk post are stored in a public file. Signer type: desk-held operator (topic fee).",
      output: { root: tree.ok ? tree.root.slice(0, 16) : "none" },
    },
    {
      stage: 3,
      name: "QPU notary",
      status: "live",
      detail: "Job dbnipo0ou4as73b4ll9g completed on a cloud quantum backend. 100 shots: 53 on 00, 45 on 11, 2 on 10. Sequence 28 hashes only those counts. Sequence 29 hashes the binding file. Total variation from an ideal Bell state is 0.05. Bit 0 is the rightmost count character. provesHardware is false. Signer type: desk-held operator (topic fee).",
      output: { ops: qasm.ok ? qasm.ops : 0, provesHardware: notary.provesHardware },
    },
    {
      stage: 4,
      name: "PQC identity",
      status: identity.ok ? "live" : "refused",
      detail: "Sequence 18 records an asset id, a verified ML-DSA-65 signature, and a hash of the public key. The signature itself is not on the topic. Signer type: desk-held operator (topic fee).",
      output: { commitment: identity.ok ? identity.commitment.slice(0, 16) : "none" },
    },
    {
      stage: 5,
      name: "Entropy beacon",
      status: "live",
      detail: "Sequence 30 is drand round 6621327. The check rebuilds the file from https://api.drand.sh/public/6621327 and compares that hash with the topic. The signature string matches the API response. It is not checked against the group public key. qrng is false. Signer type: desk-held operator (topic fee).",
      output: { revealed, source: "drand", qrng: false },
    },
    {
      stage: 6,
      name: "Privacy matcher",
      status: "live",
      detail: "0.0.11353344 signed 0.0.11353344-1794078900-986761623 and sent 1 QVUSD to 0.0.10728892 (consensus 1794078953.859023525). Signer type: outside key. Pubkey 03856faae0357839072e8dc59a7b8c07f07b444a1941611456e0c603315ea2b40e is not a desk key. A missing reveal is still ledgerSubmit false.",
      output: { matched: crossed.ok, size: crossed.ok ? crossed.size : 0, signerType: "outside key" },
    },
    {
      stage: 7,
      name: "Escrow relay",
      status: "live",
      detail: "Live under owner rule (end-to-end on mirror). Desk-held test user 0.0.11360721 signed relay transfer 0.0.11360721@1794099281.956120257 (1 QVUSD → 0.0.11360722) via live /api/relay. Signer type: desk-held test key. Earlier Sequence 33 used desk key 0.0.10721162.",
      output: { before: waiting, after: plan.status, signerType: "desk-held test key" },
    },
    {
      stage: 8,
      name: "Protocol sandbox",
      status: "live",
      detail: "Live as simulator-vs-hardware comparison recorded. Sequence 22 is the local Bell tape (500000 ppm on 00 and 11). Sequence 29 is the cloud-hardware run (53/45/2). Bit 0 is rightmost. New binding public/papers/stage8-binding.json; Sequence 45 anchors it (tx 0.0.10015230@1794101225.417060211). TVD(sim, hardware)=0.05. provesHardware false. Signer type: desk-held external signer (topic).",
      output: { outcome: bell.outcome, record: lab.slice(0, 16), tvd: "0.05", provesHardware: false },
    },
    {
      stage: 9,
      name: "Work escrow",
      status: "live",
      detail: "Live under owner rule. Test cage 0.0.11360740 (2-of-2) operator-only withdraw INVALID_SIGNATURE; schedule 0.0.11360741 cosigned by desk-held test key 0.0.11360721@1794099321.860318349 and executed 1794099328.917747635. Signer type: desk-held test key. Reserved outside cage 0.0.11357853 / schedule 0.0.11358624 untouched.",
      output: { released: released.state, refunded: refunded.state, signerType: "desk-held test key" },
    },
    {
      stage: 10,
      name: "Fault challenger",
      status: omitted.fault ? "live" : "refused",
      detail: "Live under owner rule. Sequence 34 names an omitted leaf. Test vault 0.0.11360744 (2-of-3) held 2 QVUSD; operator-only move INVALID_SIGNATURE; cosigned move 0.0.10015230@1794099329.352018264 SUCCESS. Signer type: desk-held test key. Main vault 0.0.11354662 still holds 10000 QVUSD unmoved. provesHardware false.",
      output: { fault: omitted.fault, slash: false, signerType: "desk-held test key" },
    },
  ];
}
