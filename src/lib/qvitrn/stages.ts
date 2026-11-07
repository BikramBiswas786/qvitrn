import { runCircuit } from "./circuit";
import { sha384Text } from "./hash";
import { clearUniformPrice } from "./auction/clear.ts";
import { commitAuctionOrder } from "./auction/commitment.ts";
import { PRIVACY_MODEL } from "./auction/types.ts";
import { buildMerkle } from "./merkle";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "./mldsa";
import { toHex, utf8 } from "./bytes";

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
  const auctionBid = {
    orderId: "demo-bid",
    side: "bid" as const,
    price: 110,
    size: 4,
    salt: "bid-salt",
    account: "0.0.10729772",
    revealedAt: 1,
  };
  const auctionAsk = {
    orderId: "demo-ask",
    side: "ask" as const,
    price: 100,
    size: 3,
    salt: "ask-salt",
    account: "0.0.10728892",
    revealedAt: 1,
  };
  const auctionClear = clearUniformPrice([auctionBid, auctionAsk]);
  const auctionCommit = commitAuctionOrder({
    side: auctionBid.side,
    price: auctionBid.price,
    size: auctionBid.size,
    salt: auctionBid.salt,
    account: auctionBid.account,
  });
  // Legacy pairwise helper still exercised for compatibility.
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
  const fault = challengeHash("abc", "abd");

  return [
    {
      stage: 1,
      name: "Gateway",
      status: authorized.ok && first && second && !third ? "partial" : "refused",
      detail: "Token bucket and an ML-DSA check on a transfer message. The operator key is still an environment variable. This does not move HBAR.",
      output: { allowed: String(first && second && !third), signed: authorized.ok },
    },
    {
      stage: 2,
      name: "Merkle rollup",
      status: tree.ok ? "live" : "refused",
      detail: "Three leaves fold into one SHA-384 root. The live post is /rollup.",
      output: { root: tree.ok ? tree.root.slice(0, 16) : "none" },
    },
    {
      stage: 3,
      name: "QPU notary",
      status: "refused",
      detail: "OpenQASM is parsed and a hash is computed. No call is made to IBM, D-Wave, Braket, or Azure. The hash does not prove hardware.",
      output: { ops: qasm.ok ? qasm.ops : 0, provesHardware: notary.provesHardware },
    },
    {
      stage: 4,
      name: "PQC identity",
      status: identity.ok ? "live" : "refused",
      detail: "An asset id is bound to an ML-DSA-65 public key. Hedera account keys are not replaced.",
      output: { commitment: identity.ok ? identity.commitment.slice(0, 16) : "none" },
    },
    {
      stage: 5,
      name: "Entropy beacon",
      status: "refused",
      detail: "Commit-reveal works. The seed is a CSPRNG, not a quantum random source.",
      output: { revealed, source: "csprng" },
    },
    {
      stage: 6,
      name: "Commit-reveal batch auction",
      status: "partial",
      detail:
        "Uniform-price call auction over a commit/reveal window. privacyModel=commit-reveal. Not Paillier and not homomorphic: the server sees plain integers after reveal. Non-revealers get a Stage 7 forfeiture plan only (no ledger submit).",
      output: {
        privacyModel: PRIVACY_MODEL,
        ciphertextComparison: false,
        clearingPrice: auctionClear.clearingPrice ?? -1,
        matchedVolume: auctionClear.matchedVolume,
        commitPrefix: auctionCommit.slice(0, 16),
        legacyPairMatched: crossed.ok,
      },
    },
    {
      stage: 7,
      name: "Escrow relay",
      status: "partial",
      detail: "A transfer stays unsigned until two signatures are attached. Nothing is submitted to Hedera.",
      output: { before: waiting, after: plan.status },
    },
    {
      stage: 8,
      name: "Protocol sandbox",
      status: "partial",
      detail: "Bell, Deutsch, GHZ, and Max-Cut run as classical state vectors. This is not Qiskit and it does not issue a credential.",
      output: { outcome: bell.outcome, record: lab.slice(0, 16) },
    },
    {
      stage: 9,
      name: "Work escrow",
      status: "partial",
      detail: "A book entry releases on a receipt before the deadline and refunds after it. There is no on-chain allowance.",
      output: { released: released.state, refunded: refunded.state },
    },
    {
      stage: 10,
      name: "Fault challenger",
      status: "refused",
      detail: "Two hashes are compared. A mismatch is marked slashable. No stake token moves.",
      output: { mismatch: fault.mismatch, slash: fault.slash },
    },
  ];
}
