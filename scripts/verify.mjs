#!/usr/bin/env node
/**
 * Stranger check script. No operator key. No secrets.
 *
 * Usage:
 *   node scripts/verify.mjs document "<text>" <sequence>
 *   node scripts/verify.mjs digest <sha384-hex> <sequence>
 *   node scripts/verify.mjs sequence 37
 *   node scripts/verify.mjs sequence 38
 *   node scripts/verify.mjs stage6
 *   node scripts/verify.mjs job <sequence>
 *   node scripts/verify.mjs expected
 *
 * `expected` prints and checks the published outputs for sequences 37 and 38
 * and the Stage 6 transfer.
 */
import { createHash } from "node:crypto";

const TOPIC = "0.0.11345042";
const CUSTODY_TOPIC = "0.0.11361992";
const TOKEN = "0.0.11345194";
const OPERATOR = "0.0.10015230";
const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
const STAGE6_TX = "0.0.11353344-1794078900-986761623";
const OUTSIDE = "0.0.11353344";
const STAGE6_PAYEE = "0.0.10728892";

const EXPECTED_37 = {
  sequence: 37,
  feePayer: OPERATOR,
  payee: "0.0.11353312",
  tool: "bell_pair",
  circ: "bell",
  file: "0.0.11357240",
  intent:
    "4fb14bb4223851fa4ed0e1e1e382c84e4e54c70b811b23d5087c442ce8a869a16c91ccb48821dde278b32002ecd980f9",
  userPaid: false,
  clerkIsOperator: true,
};

const EXPECTED_38 = {
  sequence: 38,
  feePayer: OPERATOR,
  payee: OUTSIDE,
  tool: "bell_pair",
  circ: "bell",
  file: "0.0.11357554",
  intent:
    "a23bb55ab730a11b0925e7a121a4668147dd1394e54b66551e00b4cc85c2b41c537a3b7cebd7cb1c1bb83389eb42ab1d",
  userPaid: false,
  clerkIsOperator: true,
};

const EXPECTED_STAGE6 = {
  transactionId: STAGE6_TX,
  status: "SUCCESS",
  payer: OUTSIDE,
  from: OUTSIDE,
  to: STAGE6_PAYEE,
  tokenId: TOKEN,
  amount: 1,
  consensus: "1794078953.859023525",
  deskCannotSign: true,
};

function sha384Text(value) {
  return createHash("sha384").update(value, "utf8").digest("hex");
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "qvitrn-verify/1" } });
  if (!response.ok) throw new Error(`${url} -> HTTP ${response.status}`);
  return response.json();
}

async function readSequence(sequence) {
  const row = await fetchJson(`${MIRROR}/topics/${TOPIC}/messages/${sequence}`);
  const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8"));
  return {
    sequence: row.sequence_number,
    feePayer: row.payer_account_id,
    consensus: row.consensus_timestamp,
    note,
  };
}

function summarizeSequence(row) {
  const out = {
    sequence: row.sequence,
    feePayer: row.feePayer,
    payee: row.note.payee ?? null,
    tool: row.note.tool ?? null,
    circ: row.note.circ ?? null,
    file: row.note.file ?? null,
    intent: row.note.intent ?? null,
    userPaid: false,
    clerkIsOperator: row.feePayer === OPERATOR,
  };
  if (typeof row.note.payload === "string") out.payload = row.note.payload;
  return out;
}

async function checkDocument(digest, sequence) {
  if (!/^[0-9a-f]{96}$/.test(digest)) {
    return { ok: false, verdict: "miss", detail: "Digest must be lowercase SHA-384 hex (96 chars)." };
  }
  const row = await readSequence(sequence);
  const payload = typeof row.note.payload === "string" ? row.note.payload : "";
  const intent = typeof row.note.intent === "string" ? row.note.intent : "";
  const matched = payload === digest ? "payload" : intent === digest ? "intent" : null;
  if (!matched) {
    return {
      ok: true,
      verdict: "miss",
      sequence: row.sequence,
      feePayer: row.feePayer,
      digest,
      detail: "No payload or intent field equals that digest at this sequence.",
    };
  }
  return {
    ok: true,
    verdict: "hit",
    sequence: row.sequence,
    feePayer: row.feePayer,
    payee: row.note.payee ?? null,
    matched,
    digest,
    consensus: row.consensus,
  };
}

async function checkStage6() {
  const body = await fetchJson(`${MIRROR}/transactions/${STAGE6_TX}`);
  const tx = body.transactions?.[0];
  if (!tx) return { ok: false, detail: "Stage 6 transaction not found on the mirror." };
  const transfers = tx.token_transfers ?? [];
  const from = transfers.find((t) => t.account === OUTSIDE && t.amount === -1 && t.token_id === TOKEN);
  const to = transfers.find((t) => t.account === STAGE6_PAYEE && t.amount === 1 && t.token_id === TOKEN);
  const report = {
    transactionId: tx.transaction_id,
    status: tx.result,
    payer: String(tx.transaction_id).split("-")[0],
    from: from ? OUTSIDE : null,
    to: to ? STAGE6_PAYEE : null,
    tokenId: TOKEN,
    amount: from && to ? 1 : 0,
    consensus: tx.consensus_timestamp,
    deskCannotSign: true,
  };
  const match =
    report.status === EXPECTED_STAGE6.status &&
    report.payer === EXPECTED_STAGE6.payer &&
    report.from === EXPECTED_STAGE6.from &&
    report.to === EXPECTED_STAGE6.to &&
    report.amount === EXPECTED_STAGE6.amount &&
    report.consensus === EXPECTED_STAGE6.consensus;
  return { ok: match, report, expected: EXPECTED_STAGE6 };
}

function sameShape(actual, expected) {
  return JSON.stringify(actual) === JSON.stringify(expected);
}

async function expected() {
  const s37 = summarizeSequence(await readSequence(37));
  const s38 = summarizeSequence(await readSequence(38));
  const stage6 = await checkStage6();
  const report = {
    sequence37: { actual: s37, expected: EXPECTED_37, match: sameShape(s37, EXPECTED_37) },
    sequence38: { actual: s38, expected: EXPECTED_38, match: sameShape(s38, EXPECTED_38) },
    stage6: { actual: stage6.report, expected: EXPECTED_STAGE6, match: stage6.ok },
    notes: [
      "Sequences 37 and 38 name a payee. The operator paid the topic fee. They are not user-paid transactions.",
      "Stage 6 payer is 0.0.11353344. The desk cannot sign for that account.",
      "provesHardware is false. qrng is false. Stamp does not mint.",
    ],
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.sequence37.match || !report.sequence38.match || !report.stage6.match) process.exit(1);
}


async function checkJob(sequence) {
  if (!/^[1-9][0-9]{0,9}$/.test(String(sequence))) {
    return { ok: false, detail: "Sequence must be a topic number." };
  }
  const row = await readSequence(sequence);
  const note = row.note ?? {};
  const jobHash = typeof note.intent === "string" ? note.intent : null;
  const tool = typeof note.tool === "string" ? note.tool : null;
  const payload = typeof note.payload === "string" ? note.payload : null;
  if (!jobHash || !/^[0-9a-f]{96}$/.test(jobHash)) {
    return { ok: false, sequence: row.sequence, detail: "No job hash (intent) on that sequence." };
  }
  let paid = false;
  let payment = null;
  try {
    const body = await fetchJson(
      `${MIRROR}/transactions?account.id=${OPERATOR}&transactiontype=CRYPTOTRANSFER&limit=25&order=desc`,
    );
    for (const tx of body.transactions ?? []) {
      if (tx.result !== "SUCCESS") continue;
      let memo = "";
      if (typeof tx.memo_base64 === "string" && tx.memo_base64.length > 0) {
        try {
          memo = Buffer.from(tx.memo_base64, "base64").toString("utf8");
        } catch {
          continue;
        }
      }
      if (memo !== jobHash) continue;
      const credit = (tx.token_transfers ?? []).find(
        (t) => t.token_id === TOKEN && t.account === OPERATOR && t.amount === 1,
      );
      const debit = (tx.token_transfers ?? []).find(
        (t) => t.token_id === TOKEN && t.amount === -1 && t.account !== OPERATOR,
      );
      if (!credit || !debit) continue;
      const payer = String(tx.transaction_id).split("-")[0] ?? "";
      if (payer === OPERATOR || payer !== debit.account) continue;
      paid = true;
      payment = {
        transactionId: tx.transaction_id,
        payer,
        consensus: tx.consensus_timestamp,
        amount: 1,
        memo,
      };
      break;
    }
  } catch (err) {
    return {
      ok: false,
      sequence: row.sequence,
      jobHash,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
  return {
    ok: true,
    sequence: row.sequence,
    feePayer: row.feePayer,
    tool,
    payload,
    jobHash,
    paid,
    payment,
    clerkIsOperator: row.feePayer === OPERATOR,
    detail: paid
      ? "Job hash is on the topic. A non-desk 1 QVUSD payment with that memo is on the mirror."
      : "Job hash is on the topic. Still unpaid (operator topic fee does not count as the job price).",
  };
}



async function checkGuardClock(sequence) {
  const row = await readSequence(sequence);
  const note = row.note ?? {};
  if (note.v !== "q-vitrn/guard-commit@1" && note.v !== "q-vitrn/guard-reveal@1") {
    return { ok: false, detail: "Not a guard clock commit/reveal.", sequence: row.sequence, v: note.v };
  }
  return {
    ok: true,
    sequence: row.sequence,
    v: note.v,
    spendHash: note.spendHash ?? null,
    commitHash: note.commitHash ?? null,
    revealAfter: note.revealAfter ?? null,
    windowSeconds: note.windowSeconds ?? null,
    waitedSeconds: note.waitedSeconds ?? null,
    accountId: note.accountId ?? null,
    to: note.to ?? null,
    amount: note.amount ?? null,
    citation: note.citation ?? null,
    detail: note.v === "q-vitrn/guard-commit@1" ? "Guard clock commit." : "Guard clock reveal.",
  };
}

async function checkTthreshold(sequence) {
  const row = await readSequence(sequence);
  const note = row.note;
  if (note.v !== "q-vitrn/tthreshold-anchor@1" && note.v !== "q-vitrn/tthreshold-round@1") {
    return { ok: false, detail: "Not a tthreshold anchor/round.", sequence: row.sequence, v: note.v };
  }
  return {
    ok: true,
    sequence: row.sequence,
    v: note.v,
    policyId: note.policyId ?? null,
    releaseHash: note.releaseHash ?? null,
    roundsRoot: note.roundsRoot ?? null,
    roundHash: note.roundHash ?? null,
    round: note.round ?? null,
    cageId: note.cageId ?? null,
    beneficiary: note.beneficiary ?? null,
    amount: note.amount ?? null,
    scheme: note.scheme ?? null,
    honesty: note.honesty ?? null,
    detail: note.v === "q-vitrn/tthreshold-round@1" ? "Tthreshold round digest." : "Tthreshold release anchor.",
  };
}

async function checkTescrow(sequence) {
  if (!/^[1-9][0-9]{0,9}$/.test(String(sequence))) {
    return { ok: false, detail: "Sequence must be a topic number." };
  }
  const row = await readSequence(sequence);
  const note = row.note ?? {};
  if (note.v !== "q-vitrn/tescrow-anchor@1") {
    return { ok: false, sequence: row.sequence, detail: "Not a tescrow anchor.", noteVersion: note.v ?? null };
  }
  return {
    ok: true,
    sequence: row.sequence,
    feePayer: row.feePayer,
    policyId: note.policyId ?? null,
    approvalsHash: note.approvalsHash ?? null,
    releaseHash: note.releaseHash ?? null,
    cageId: note.cageId ?? null,
    beneficiary: note.beneficiary ?? null,
    amount: note.amount ?? null,
    parties: note.parties ?? null,
    honesty: note.honesty ?? null,
    detail: "Tescrow anchor on the mirror. Quorum was ML-DSA multi-sig aggregation, not a lattice threshold scheme.",
  };
}


async function checkGuard(sequence) {
  if (!/^[1-9][0-9]{0,9}$/.test(String(sequence))) {
    return { ok: false, detail: "Sequence must be a topic number." };
  }
  const row = await readSequence(sequence);
  const note = row.note ?? {};
  if (note.v !== "q-vitrn/guard@1" && note.v !== "q-vitrn/guard-receipt@1") {
    return { ok: false, sequence: row.sequence, detail: "Not a guard registration or receipt.", noteVersion: note.v ?? null };
  }
  return {
    ok: true,
    sequence: row.sequence,
    feePayer: row.feePayer,
    version: note.v,
    accountId: note.accountId ?? null,
    to: note.to ?? null,
    amount: note.amount ?? null,
    pkSha384: note.pkSha384 ?? null,
    spendHash: note.spendHash ?? null,
    registrationId: note.registrationId ?? null,
    detail: note.v === "q-vitrn/guard@1" ? "Guard registration on the mirror." : "Guard spend receipt on the mirror.",
  };
}

async function checkJobbatch(sequence) {
  if (!/^[1-9][0-9]{0,9}$/.test(String(sequence))) {
    return { ok: false, detail: "Sequence must be a topic number." };
  }
  const row = await readSequence(sequence);
  const note = row.note ?? {};
  if (note.v !== "q-vitrn/jobbatch@1") {
    return { ok: false, sequence: row.sequence, detail: "Not a jobbatch anchor.", noteVersion: note.v ?? null };
  }
  return {
    ok: true,
    sequence: row.sequence,
    feePayer: row.feePayer,
    root: note.root ?? null,
    n: note.n ?? null,
    leaves: note.leaves ?? null,
    leavesDigest: note.leavesDigest ?? null,
    workerAccountId: note.workerAccountId ?? null,
    dataOwnerAccountId: note.dataOwnerAccountId ?? null,
    workerAmount: note.workerAmount ?? null,
    dataOwnerAmount: note.dataOwnerAmount ?? null,
    honesty: note.honesty ?? null,
    detail: "Jobbatch anchor on the mirror. Merkle batch, not a STARK.",
  };
}

function jobbatchPair(left, right) {
  const [a, b] = left < right ? [left, right] : [right, left];
  return sha384Text(`q-vitrn/jobbatch@1\n${a}\n${b}`);
}

function verifyJobbatchProof(leaf, proof, root) {
  if (!/^[0-9a-f]{96}$/.test(leaf) || !/^[0-9a-f]{96}$/.test(root)) return false;
  if (!Array.isArray(proof) || !proof.every((p) => /^[0-9a-f]{96}$/.test(p))) return false;
  let acc = leaf;
  for (const sibling of proof) acc = jobbatchPair(acc, sibling);
  return acc === root;
}


async function checkJobbatchStark(sequence) {
  if (!/^[1-9][0-9]{0,9}$/.test(String(sequence))) {
    return { ok: false, detail: "Sequence must be a topic number." };
  }
  const row = await readSequence(sequence);
  const note = row.note ?? {};
  if (note.v !== "q-vitrn/jobbatch-stark@1") {
    return { ok: false, sequence: row.sequence, detail: "Not a jobbatch-stark anchor.", noteVersion: note.v ?? null };
  }
  return {
    ok: true,
    sequence: row.sequence,
    rootHex: note.rootHex ?? null,
    n: note.n ?? null,
    pqSound: note.pqSound === true,
    scheme: note.scheme ?? null,
    honesty: note.honesty ?? null,
    detail: note.pqSound === true
      ? "PQ-sound STARK jobbatch anchor. Full receipt verify offline via qvitrn-jobbatch-stark verify."
      : "Jobbatch-stark note without pqSound.",
  };
}

async function checkBridgeAttest(sequence) {
  if (!/^[1-9][0-9]{0,9}$/.test(String(sequence))) {
    return { ok: false, detail: "Sequence must be a topic number." };
  }
  const row = await readSequence(sequence);
  const note = row.note ?? {};
  if (note.v !== "q-vitrn/bridge-attest@1") {
    return { ok: false, sequence: row.sequence, detail: "Not a bridge-attest note.", noteVersion: note.v ?? null };
  }
  return {
    ok: true,
    sequence: row.sequence,
    chain: note.chain ?? null,
    height: note.height ?? null,
    blockHash: note.blockHash ?? null,
    messageHash: note.messageHash ?? null,
    threshold: note.threshold === true,
    label: note.label ?? null,
    detail: "Bridge PQ attestation on the mirror. Desk-held test keys.",
  };
}


async function checkLadder(sequence) {
  if (!/^[1-9][0-9]{0,9}$/.test(String(sequence))) {
    return { ok: false, detail: "Sequence must be a topic number." };
  }
  const row = await readSequence(sequence);
  const note = row.note ?? {};
  if (note.v !== "q-vitrn/ladder-anchor@1") {
    return { ok: false, sequence: row.sequence, detail: "Not a ladder anchor.", noteVersion: note.v ?? null };
  }
  return {
    ok: true,
    sequence: row.sequence,
    rung: note.rung ?? null,
    amount: note.amount ?? null,
    paymentHash: note.paymentHash ?? null,
    policyId: note.policyId ?? null,
    honesty: note.honesty ?? null,
    detail: "Ladder payment anchor on the mirror.",
  };
}


async function checkGuardBond(sequence) {
  if (!/^[1-9][0-9]{0,9}$/.test(String(sequence))) {
    return { ok: false, detail: "Sequence must be a topic number." };
  }
  const row = await readSequence(sequence);
  const note = row.note ?? {};
  const allowed = ["q-vitrn/guard-bond@1", "q-vitrn/guard-bond-return@1", "q-vitrn/guard-slash@1"];
  if (!allowed.includes(note.v)) {
    return { ok: false, sequence: row.sequence, detail: "Not a guard-bond family note.", noteVersion: note.v ?? null };
  }
  return {
    ok: true,
    sequence: row.sequence,
    v: note.v,
    bondCageId: note.bondCageId ?? null,
    bondAmount: note.bondAmount ?? null,
    spender: note.spender ?? null,
    challenger: note.challenger ?? null,
    reason: note.reason ?? null,
    honesty: note.honesty ?? null,
    detail: "Bonded on-spend note on the mirror. Economic deterrent, not Shor-proof.",
  };
}


async function checkCustody(sequence, topicId = CUSTODY_TOPIC) {
  if (!/^[1-9][0-9]{0,9}$/.test(String(sequence))) {
    return { ok: false, detail: "Sequence must be a topic number." };
  }
  const url = `${MIRROR}/topics/${topicId}/messages/${sequence}`;
  const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "qvitrn-verify/1" } });
  if (!response.ok) return { ok: false, detail: `Mirror HTTP ${response.status}` };
  const row = await response.json();
  const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8"));
  if (note.v !== "q-vitrn/custody-root@1" && note.v !== "q-vitrn/custody-pack@1") {
    return { ok: false, sequence: row.sequence_number, detail: "Not a custody note.", noteVersion: note.v ?? null };
  }
  return {
    ok: true,
    sequence: row.sequence_number,
    topicId,
    packRoot: note.packRoot ?? null,
    assetAccountId: note.assetAccountId ?? null,
    honesty: note.honesty ?? null,
    detail: "Custody pack root on the mirror.",
  };
}

async function checkCustodyPackFile(path, expectedRoot) {
  const fs = await import("node:fs");
  const { createHash } = await import("node:crypto");
  const pack = JSON.parse(fs.readFileSync(path, "utf8"));
  if (pack.v !== "q-vitrn/custody-pack@1") return { ok: false, detail: "Not a custody pack." };
  // Recompute root with same canonicalization as custody.ts
  const seqLines = [...pack.sequences].map((s) => `${s.topicId}#${s.sequence}:${s.v ?? ""}`).sort();
  const schLines = [...(pack.schedules ?? [])].map((s) => `${s.scheduleId}:${s.status ?? ""}`).sort();
  const canonical = [
    "q-vitrn/custody-pack@1",
    `asset=${pack.assetAccountId}`,
    `tokenId=${pack.tokenId}`,
    `policy=${JSON.stringify(pack.policy)}`,
    `threshold=${pack.threshold ? JSON.stringify(pack.threshold) : "none"}`,
    ...seqLines.map((l) => `seq=${l}`),
    ...schLines.map((l) => `sch=${l}`),
    `primaryTopic=${pack.primaryTopicId}`,
    `custodyTopic=${pack.custodyTopicId}`,
    `createdAt=${pack.createdAt}`,
    `label=${pack.label}`,
  ].join("\n");
  const packRoot = createHash("sha384").update(canonical, "utf8").digest("hex");
  if (expectedRoot && expectedRoot !== packRoot) {
    return { ok: false, packRoot, expectedRoot, detail: "Root mismatch." };
  }
  const checked = [];
  for (const ref of pack.sequences) {
    const url = `${MIRROR}/topics/${ref.topicId}/messages/${ref.sequence}`;
    const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "qvitrn-verify/1" } });
    if (!response.ok) {
      checked.push({ ...ref, ok: false, status: response.status });
      return { ok: false, packRoot, checked, detail: `Mirror miss ${ref.topicId}/${ref.sequence}` };
    }
    const row = await response.json();
    const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8"));
    const ok = !ref.v || ref.v === note.v;
    checked.push({ topicId: ref.topicId, sequence: ref.sequence, v: note.v ?? null, ok });
    if (!ok) return { ok: false, packRoot, checked, detail: "Schema mismatch on mirror." };
  }
  return { ok: true, packRoot, checked, detail: `Pack verified against mirror (${checked.length} msgs).` };
}


async function checkMigrate(sequence) {
  if (!/^[1-9][0-9]{0,9}$/.test(String(sequence))) {
    return { ok: false, detail: "Sequence must be a topic number." };
  }
  const row = await readSequence(sequence);
  const note = row.note ?? {};
  if (note.v !== "q-vitrn/migrate@1") {
    return { ok: false, sequence: row.sequence, detail: "Not a migrate receipt.", noteVersion: note.v ?? null };
  }
  return {
    ok: true,
    sequence: row.sequence,
    migrateHash: note.migrateHash ?? null,
    oldAccountId: note.oldAccountId ?? null,
    dualSigned: note.dualSigned === true,
    label: note.label ?? null,
    detail: "Migration ceremony receipt on the mirror.",
  };
}

async function checkZkmlRoyalty(sequence) {
  if (!/^[1-9][0-9]{0,9}$/.test(String(sequence))) {
    return { ok: false, detail: "Sequence must be a topic number." };
  }
  const row = await readSequence(sequence);
  const note = row.note ?? {};
  if (note.v !== "q-vitrn/zkml-royalty@1") {
    return { ok: false, sequence: row.sequence, detail: "Not a zkml-royalty note.", noteVersion: note.v ?? null };
  }
  return {
    ok: true,
    sequence: row.sequence,
    label: note.label ?? null,
    inputDigestHex: note.inputDigestHex ?? null,
    pqSound: note.pqSound === true,
    scheme: note.scheme ?? null,
    detail: "zkML royalty note (STARK + threshold ML-DSA-65).",
  };
}

function usage() {
  console.error(`usage:
  node scripts/verify.mjs document "<text>" <sequence>
  node scripts/verify.mjs digest <sha384-hex> <sequence>
  node scripts/verify.mjs sequence <37|38|n>
  node scripts/verify.mjs stage6
  node scripts/verify.mjs job <sequence>
  node scripts/verify.mjs tescrow <sequence>
  node scripts/verify.mjs guard <sequence>
  node scripts/verify.mjs jobbatch <sequence>
  node scripts/verify.mjs tthreshold <sequence>
  node scripts/verify.mjs guard-clock <sequence>
  node scripts/verify.mjs jobbatch-proof <root> <leaf> <proof-json-array>
  node scripts/verify.mjs jobbatch-stark <sequence>
  node scripts/verify.mjs attest <sequence>
  node scripts/verify.mjs ladder <sequence>
  node scripts/verify.mjs guard-bond <sequence>
  node scripts/verify.mjs custody <sequence>
  node scripts/verify.mjs custody-pack <pack.json> [expectedRoot]
  node scripts/verify.mjs migrate <sequence>
  node scripts/verify.mjs zkml-royalty <sequence>
  node scripts/verify.mjs expected`);
  process.exit(2);
}

const [cmd, a, b] = process.argv.slice(2);
if (!cmd) usage();

try {
  if (cmd === "document") {
    if (a === undefined || !b) usage();
    const digest = sha384Text(a);
    const result = await checkDocument(digest, b);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.verdict === "hit" ? 0 : 1);
  }
  if (cmd === "digest") {
    if (!a || !b) usage();
    const result = await checkDocument(a.toLowerCase(), b);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.verdict === "hit" ? 0 : 1);
  }
  if (cmd === "sequence") {
    if (!a) usage();
    const row = await readSequence(a);
    console.log(JSON.stringify(summarizeSequence(row), null, 2));
    process.exit(0);
  }
  if (cmd === "stage6") {
    const result = await checkStage6();
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "job") {
    if (!a) usage();
    const result = await checkJob(a);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "tescrow") {
    if (!a) usage();
    const result = await checkTescrow(a);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "guard") {
    if (!a) usage();
    const result = await checkGuard(a);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "guard-clock") {
    if (!a) usage();
    const result = await checkGuardClock(a);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "tthreshold") {
    if (!a) usage();
    const result = await checkTthreshold(a);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "jobbatch") {
    if (!a) usage();
    const result = await checkJobbatch(a);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "jobbatch-proof") {
    if (!a || !b || !process.argv[4]) usage();
    const proof = JSON.parse(process.argv[4]);
    const root = a.toLowerCase();
    const leaf = b.toLowerCase();
    const hit = verifyJobbatchProof(leaf, proof, root);
    const result = { ok: hit, root, leaf, proofLen: proof.length, detail: hit ? "Inclusion proof hits." : "Inclusion proof misses." };
    console.log(JSON.stringify(result, null, 2));
    process.exit(hit ? 0 : 1);
  }
  if (cmd === "jobbatch-stark") {
    if (!a) usage();
    const result = await checkJobbatchStark(a);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "attest") {
    if (!a) usage();
    const result = await checkBridgeAttest(a);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "ladder") {
    if (!a) usage();
    const result = await checkLadder(a);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "guard-bond") {
    if (!a) usage();
    const result = await checkGuardBond(a);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "custody") {
    if (!a) usage();
    const result = await checkCustody(a, b || CUSTODY_TOPIC);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "custody-pack") {
    if (!a) usage();
    const result = await checkCustodyPackFile(a, b);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "migrate") {
    if (!a) usage();
    const result = await checkMigrate(a);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "zkml-royalty") {
    if (!a) usage();
    const result = await checkZkmlRoyalty(a);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "expected") {
    await expected();
    process.exit(0);
  }
  usage();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
