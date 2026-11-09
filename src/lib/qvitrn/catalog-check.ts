import { keccak_256 } from "@noble/hashes/sha3.js";
import { attestGate } from "./attest";
import { bidCommitmentOf, pickWinner, type Auction2BidReveal } from "./auction2";
import { toHex, utf8 } from "./bytes";
import { isFraudulent, type BridgeFraudClaim } from "./bridge-fraud";
import { passMessage, PASS_CLAIM_AMOUNT, SERVICES } from "./catalog";
import { checkCageWitness } from "./lattice-cage";
import { runCircuit } from "./circuit";
import { packRootOf, type CustodyPack } from "./custody";
import { judgeReceipt } from "./fault";
import { detectEquivocation } from "./guard";
import { consumeCanonical, sha384Text } from "./hash";
import { canonicalJobBytes, parseJob } from "./job";
import { prepareJob } from "./prepare";
import { buildJobbatchMerkle, verifyJobbatchMerkle } from "./jobbatch";
import { chooseRung } from "./ladder";
import { buildMerkle, verifyMerkle } from "./merkle";
import { migrateMessageBytes, validateMigrateIntent, verifyMigrateMlDsa } from "./migrate";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "./mldsa";
import { royaltyGateMessageBytes, verifyRoyaltyGateSig, type RoyaltyGatePayment } from "./royalty-gate";
import { compactSegwitNote, witnessBytes } from "./segwit";
import { addPlanSignature, createTransferPlan, openWork, settleWork } from "./stages";
import { validatePolicyInput } from "./tescrow";
import { schemeOf } from "./tthreshold";
import cageReport from "../../../public/papers/lattice-cage.json" with { type: "json" };
import { fromHex } from "./bytes";

export type ServiceCheck = {
  id: string;
  name: string;
  ok: boolean;
  detail: string;
};

function leaf(label: string): string {
  return sha384Text(`q-vitrn/stress-leaf@1\n${label}`);
}

export function runServiceChecks(): { ok: boolean; passed: number; failed: number; checks: ServiceCheck[] } {
  const keys = generateMlDsa65();
  const pk = toHex(keys.publicKey);
  const checks: ServiceCheck[] = [];

  function push(id: string, ok: boolean, detail: string) {
    const card = SERVICES.find((item) => item.id === id);
    checks.push({ id, name: card?.name ?? id, ok, detail });
  }

  const stampMessage = utf8(passMessage("0.0.10721162", "0xd7d4789b59ff215403519ba08da384f89c95da41", PASS_CLAIM_AMOUNT));
  const stampSig = signMlDsa65(stampMessage, keys.secretKey);
  const flipped = new Uint8Array(stampSig);
  flipped[0] ^= 1;
  const stampOk =
    stampSig.length === 3309 &&
    verifyMlDsa65(stampSig, stampMessage, keys.publicKey) &&
    !verifyMlDsa65(flipped, stampMessage, keys.publicKey);
  push("stamp", stampOk, stampOk ? "ML-DSA-65 is 3309 bytes. A flipped byte fails." : "Stamp signature check failed.");

  const bell = runCircuit("bell");
  const bellOk = bell.ppm.length === 4 && bell.ppm[0] === 500000 && bell.ppm[3] === 500000 && bell.ppm[1] === 0;
  push("desk", bellOk, bellOk ? "Bell pair recomputes to 50/50 on |00> and |11>." : `Bell ppm ${bell.outcome}`);

  const batchLeaves = [leaf("a"), leaf("b"), leaf("c")];
  const batch = buildMerkle(batchLeaves);
  const batchOk = batch.ok && verifyMerkle(batch.ordered[0].leaf, batch.ordered[0].proof, batch.root);
  push("batch", batchOk, batchOk ? "Three leaves fold, and the first proof opens." : "Batch Merkle failed.");

  const omitted = leaf("omitted");
  const rollupOk = batch.ok && !verifyMerkle(omitted, [], batch.root);
  push("rollup", rollupOk, rollupOk ? "A leaf that was not included does not open the root." : "Rollup check failed.");

  const job = parseJob({
    schema: "q-vitrn/job@1",
    tool: "bell_pair",
    payeeAccountId: "0.0.10728892",
    computeUnits: 2,
    rateMicroUsd: 50000,
    purpose: "stress",
    nonce: "stressnonce",
    payloadSha384: leaf("job"),
  });
  push(
    "job",
    job.ok && canonicalJobBytes(job.ok ? job.job : ({} as never)).length > 0,
    job.ok ? "Job parses. The payload stays a hash." : job.detail,
  );

  let plan = createTransferPlan("0.0.10721162", "0.0.10728892", 1, ["0.0.10721162", "0.0.10728892"]);
  const waiting = plan.status === "awaiting_signatures";
  plan = addPlanSignature(plan, "sig-a");
  plan = addPlanSignature(plan, "sig-b");
  push("relay", waiting && plan.status === "ready", waiting && plan.status === "ready" ? "Two signatures mark the plan ready." : "Relay plan failed.");

  const released = settleWork(openWork(50, 5_000), 1_000, "receipt");
  const refunded = settleWork(openWork(50, 5_000), 9_000, null);
  push(
    "escrow",
    released.state === "released" && refunded.state === "refunded",
    released.state === "released" && refunded.state === "refunded"
      ? "A receipt before the deadline releases. Silence after it refunds."
      : "Escrow states failed.",
  );

  const policy = validatePolicyInput({
    k: 2,
    parties: [
      { id: "client", pkHex: pk },
      { id: "worker", pkHex: pk },
    ],
  });
  push("tescrow", policy.ok, policy.ok ? "A 2-of-2 lattice policy parses." : policy.detail);

  push("tthreshold", schemeOf(65) === "threshold-ml-dsa-65", "Level 65 names threshold-ml-dsa-65, not 44.");

  push(
    "ladder",
    chooseRung(1) === "fast-44" && chooseRung(9) === "value-65",
    "Amount 1 stays on the fast rung. Amount 9 moves to ML-DSA-65.",
  );

  const pack: CustodyPack = {
    v: "q-vitrn/custody-pack@1",
    label: "stress",
    assetAccountId: "0.0.10721162",
    tokenId: "0.0.11345194",
    policy: { k: 2 },
    sequences: [],
    schedules: [],
    primaryTopicId: "0.0.11345042",
    custodyTopicId: "0.0.11361992",
    createdAt: "2026-11-09T00:00:00.000Z",
  };
  const rootA = packRootOf(pack);
  const rootB = packRootOf({ ...pack, label: "other" });
  push("custody", rootA !== rootB && rootA.length === 96, "The pack root changes when the label changes.");

  const migrated = validateMigrateIntent({
    oldAccountId: "0.0.10721162",
    oldEcdsaPkHex: "02".padEnd(66, "11"),
    newMlDsa65PkHex: pk,
    nonce: "stress1",
    boundAt: "2026-11-09T00:00:00.000Z",
  });
  const migrateSig = migrated.ok ? toHex(signMlDsa65(migrateMessageBytes(migrated.intent), keys.secretKey)) : "";
  const migrateChecked = migrated.ok
    ? verifyMigrateMlDsa({ intent: migrated.intent, mlDsaSignatureHex: migrateSig })
    : { ok: false as const, detail: migrated.detail };
  push("migrate", migrateChecked.ok, migrateChecked.ok ? "The lattice key binds the migration note." : migrateChecked.detail);

  const clash = detectEquivocation(
    { accountId: "0.0.10721162", nonce: "n1", spendHash: leaf("one") },
    { accountId: "0.0.10721162", nonce: "n1", spendHash: leaf("two") },
  );
  const same = detectEquivocation(
    { accountId: "0.0.10721162", nonce: "n1", spendHash: leaf("one") },
    { accountId: "0.0.10721162", nonce: "n1", spendHash: leaf("one") },
  );
  push("guard", clash.ok === true && same.ok === false, clash.ok ? clash.detail : "Equivocation check failed.");

  const folded = buildJobbatchMerkle([leaf("j1"), leaf("j2")]);
  const foldedOk = folded.ok && verifyJobbatchMerkle(folded.ordered[0].leaf, folded.ordered[0].proof, folded.root);
  push("jobbatch", foldedOk, foldedOk ? "Two job hashes fold under the job-batch domain." : "Job batch failed.");

  const attested = attestGate(
    [
      { v: "q-vitrn/attest@1", intent: "stress", verifier: "0.0.10721162", pk, ok: true },
      { v: "q-vitrn/attest@1", intent: "stress", verifier: "0.0.10728892", pk, ok: true },
    ],
    2,
    "stress",
  );
  push("attest", attested.ok, attested.ok ? "Two distinct verifiers meet k=2." : attested.detail);

  const reveal: Auction2BidReveal = {
    v: "q-vitrn/auction2-reveal@1",
    auctionId: "stress",
    accountId: "0.0.10721162",
    price: 3,
    size: 1,
    salt: "salt-stress",
  };
  const commit = bidCommitmentOf(reveal);
  const winner = pickWinner({ mixedSeed: leaf("draw"), reveals: [reveal] });
  push(
    "auction2",
    commit.length === 96 && winner.ok && winner.winner.accountId === "0.0.10721162",
    winner.ok ? "A committed bid can be drawn. qrng stays a label, not a device." : winner.detail,
  );

  const claim: BridgeFraudClaim = {
    v: "q-vitrn/bridge-fraud@1",
    chain: "ethereum-sepolia",
    height: 1,
    blockHash: "11".repeat(32),
    claimer: "0.0.10721162",
    bondAmount: 1,
    challengeWindowSec: 60,
    nonce: "stress",
  };
  push(
    "bridge",
    isFraudulent(claim, "22".repeat(32)) && !isFraudulent(claim, "11".repeat(32)),
    "A different header at the same height is the fraud. The same header is not.",
  );

  const payment: RoyaltyGatePayment = {
    v: "q-vitrn/royalty-gate@1",
    checkpointHash: leaf("epoch"),
    beneficiary: "0.0.10728892",
    amount: 1,
    tokenId: "0.0.11345194",
    nonce: "stress1",
  };
  const royaltySig = toHex(signMlDsa65(royaltyGateMessageBytes(payment), keys.secretKey));
  push(
    "royalty",
    verifyRoyaltyGateSig({ payment, signatureHex: royaltySig, pkHex: pk }),
    "The royalty note verifies under the lattice key.",
  );

  const packed = witnessBytes("stress witness", keys.publicKey, stampSig);
  const note = compactSegwitNote({
    chunkSequence: "1",
    chunkTotal: 4,
    witnessSha384: sha384Text("witness"),
    accountId: "0.0.10721162",
    ecdsaSigHex: "ab",
  });
  push(
    "witness",
    packed.length > 1024 && utf8(note).length <= 600 && note.includes('"zk":false'),
    "The witness is larger than one topic message. The note stays under 600 bytes and says zk is false.",
  );

  const cage = checkCageWitness({
    message: cageReport.message,
    publicKey: fromHex(cageReport.pk),
    signature: fromHex(cageReport.sig),
    toEvm: cageReport.toEvm,
    amount: cageReport.amount,
    nonce: cageReport.nonce,
    leafHex: cageReport.leaf,
  });
  push("cage", cage.ok, cage.ok ? "The published cage signature still matches its sealed leaf." : cage.detail);

  const digest = sha384Text("hello desk");
  push("check", sha384Text("hello desk") === digest && digest.length === 96, "The same text always yields the same SHA-384.");

  const consumed = consumeCanonical("225", digest);
  push("consume", consumed === `q-vitrn/consume@1\n225\n${digest}`, "A consume line binds a sequence to a digest.");

  const fault = batch.ok
    ? judgeReceipt({
        leaf: omitted,
        claimedRoot: batch.root,
        anchoredRoot: batch.root,
        proof: [],
        signatureOk: true,
      })
    : { fault: false, detail: "no root" };
  push("fault", fault.fault, fault.detail);

  const offered = job.ok
    ? prepareJob({
        job: job.job,
        publicKeyHex: pk,
        signatureHex: toHex(signMlDsa65(canonicalJobBytes(job.job), keys.secretKey)),
      })
    : { ok: false as const, detail: "no job" };
  const over = job.ok
    ? prepareJob({
        job: { ...job.job, computeUnits: 21, rateMicroUsd: 50_000 },
        publicKeyHex: pk,
        signatureHex: "00",
      })
    : { ok: true as const, detail: "" };
  push(
    "offer",
    offered.ok && !over.ok,
    offered.ok && !over.ok ? "A signed quote is accepted. A gross above 1,000,000 micro-USD is refused." : over.ok ? "The cap did not refuse." : offered.ok ? over.detail : offered.detail,
  );

  const sigHash = toHex(keccak_256(stampSig));
  const passed = checks.filter((item) => item.ok).length;
  return {
    ok: passed === SERVICES.length && checks.length === SERVICES.length && sigHash.length === 64,
    passed,
    failed: checks.length - passed,
    checks,
  };
}
