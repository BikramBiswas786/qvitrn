/** Server side of the two-wallet modes. See party.ts. */
import { createHash } from "node:crypto";
import { fromHex, utf8 } from "./bytes";
import { ML_DSA_65, TOPIC_ID } from "./constants";
import { sha384Text } from "./hash";
import { verifyMlDsa65 } from "./mldsa";
import { keccakHex } from "./onboard-core.mjs";
import { anchorTopic, findSpend, treasuryPay, walletStatus, winOnce } from "./onboard.server";
import { sharedGet, sharedSet } from "./rate-limit.server";
import {
  BRIDGE_FRAUD_CHALLENGE_SCHEMA,
  BRIDGE_FRAUD_RESOLVE_SCHEMA,
  BRIDGE_FRAUD_SCHEMA,
  challengeCanonical,
  claimCanonical,
  claimHashOf,
  isFraudulent,
  type BridgeFraudChallenge,
  type BridgeFraudClaim,
} from "./bridge-fraud";
import { checkpointCanonical, checkpointHashOf, ROYALTY_GATE_CHECKPOINT_SCHEMA, ROYALTY_GATE_SCHEMA, royaltyGateCanonical, type RoyaltyCheckpoint, type RoyaltyGatePayment } from "./royalty-gate";
import {
  BRIDGE_FINALIZE_SCHEMA,
  bridgeBondRequest,
  collectCanonical,
  finalizeCanonical,
  PARTY_BRIDGE_MODE,
  PARTY_MAX_WINDOW_SEC,
  ROYALTY_COLLECT_SCHEMA,
  ROYALTY_OFFER_SCHEMA,
  royaltyOfferRequest,
} from "./party";

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
const EVM_RE = /^0x[0-9a-f]{40}$/;
type Fail = { ok: false; status: number; detail: string };
type Ok = { ok: true } & Record<string, unknown>;
const fail = (status: number, detail: string): Fail => ({ ok: false, status, detail });
const sigSha384 = (sig: Uint8Array) => createHash("sha384").update(sig).digest("hex");

/** The wallet's account and its bound key must match this ML-DSA-65 key, and the signature must verify. */
async function checkSigner(evmIn: unknown, pkHex: unknown, sigHex: unknown, message: string): Promise<{ ok: true; evm: string; accountId: string; pkKeccak: string; sig: Uint8Array } | Fail> {
  const evm = String(evmIn ?? "").toLowerCase();
  if (!EVM_RE.test(evm)) return fail(400, "Connect a wallet first.");
  const pk = fromHex(String(pkHex ?? "").replace(/^0x/, ""));
  const sig = fromHex(String(sigHex ?? "").replace(/^0x/, ""));
  if (pk.length !== ML_DSA_65.publicKeyBytes || sig.length !== ML_DSA_65.signatureBytes) return fail(400, "Need this browser's ML-DSA-65 key and signature.");
  const st = await walletStatus(evm).catch(() => null);
  if (!st) return fail(503, "The mirror did not answer. Try again.");
  if (!st.bound || !st.accountId) return fail(409, "This wallet is not set up yet. Press Set up this wallet first.");
  const pkKeccak = keccakHex(pk);
  if (pkKeccak !== st.pkKeccak) return fail(401, "This browser's lattice key is not the one bound to this wallet in PQSpendGate.");
  if (!verifyMlDsa65(sig, utf8(message), pk)) return fail(401, "The ML-DSA-65 signature did not verify.");
  return { ok: true, evm, accountId: st.accountId, pkKeccak, sig };
}

/** The payer's gate payment must be by this wallet, for this service and amount, and for exactly this request. */
async function checkPayment(authHash: unknown, evm: string, service: string, amount: number, request: unknown): Promise<{ ok: true; spendTx: string; authHash: string } | Fail> {
  const h = String(authHash ?? "").toLowerCase().replace(/^0x/, "");
  const spent = await findSpend(h);
  if (!spent) return fail(402, "No gate payment with that authorization was found. Pay first.");
  if (spent.evm !== evm) return fail(403, "That payment was made by a different wallet.");
  if (spent.service !== service || spent.amount !== amount) return fail(409, `That payment was for ${spent.service} ${spent.amount} QVUSD, not ${service} ${amount}.`);
  if (spent.request !== sha384Text(JSON.stringify(request))) return fail(409, "That payment was signed for a different request.");
  if (await sharedGet(`party-used:${h}`).catch(() => undefined)) return fail(409, "That payment was already used once.");
  return { ok: true, spendTx: spent.spendTx, authHash: h };
}

type TopicMsg = { sequence_number: number; consensus_timestamp: string; message: string };
async function topicMessage(seq: string): Promise<{ note: Record<string, unknown>; ts: number } | null> {
  if (!/^\d+$/.test(seq)) return null;
  for (let i = 0; i < 6; i++) {
    const res = await fetch(`${MIRROR}/topics/${TOPIC_ID}/messages/${seq}`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (res?.ok) {
      const m = (await res.json()) as TopicMsg;
      try {
        return { note: JSON.parse(Buffer.from(m.message, "base64").toString("utf8")) as Record<string, unknown>, ts: Number(m.consensus_timestamp) };
      } catch {
        return null;
      }
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return null;
}

/** Any later main-topic note of `schema` that names `hash` (a resolve, finalize or collect already happened). */
async function laterNote(afterSeq: string, schema: string, hash: string): Promise<string | null> {
  let url: string | null = `${MIRROR}/topics/${TOPIC_ID}/messages?sequencenumber=gt:${afterSeq}&limit=100&order=asc`;
  for (let pages = 0; url && pages < 5; pages++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!res?.ok) return null;
    const body = (await res.json()) as { messages?: TopicMsg[]; links?: { next?: string | null } };
    for (const m of body.messages ?? []) {
      const t = Buffer.from(m.message, "base64").toString("utf8");
      if (t.includes(`"v":"${schema}"`) && t.includes(hash)) return String(m.sequence_number);
    }
    url = body.links?.next ? `https://testnet.mirrornode.hedera.com${body.links.next}` : null;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Bridge fraud: wallet A claims (and pays the bond), wallet B challenges and wins the bond.

export async function partyClaim(body: Record<string, unknown>): Promise<Ok | Fail> {
  const claim = body.claim as BridgeFraudClaim;
  if (!claim || claim.v !== BRIDGE_FRAUD_SCHEMA) return fail(400, "Send the claim.");
  if (!Number.isInteger(claim.bondAmount) || claim.bondAmount < 1 || claim.bondAmount > 2) return fail(400, "The bond is 1 or 2 QVUSD.");
  if (!Number.isInteger(claim.challengeWindowSec) || claim.challengeWindowSec < 30 || claim.challengeWindowSec > PARTY_MAX_WINDOW_SEC) return fail(400, `The challenge window is 30 to ${PARTY_MAX_WINDOW_SEC} seconds.`);
  if (!/^[0-9a-f]{64}$/.test(String(claim.blockHash))) return fail(400, "blockHash must be 64 hex characters.");
  const signer = await checkSigner(body.evm, body.publicKeyHex, body.signatureHex, claimCanonical(claim));
  if (!signer.ok) return signer;
  if (claim.claimer !== signer.accountId) return fail(400, `claim.claimer must be your account ${signer.accountId}.`);
  const claimHash = claimHashOf(claim);
  const paid = await checkPayment(body.bondAuthHash, signer.evm, "bridge", claim.bondAmount, bridgeBondRequest(claimHash));
  if (!paid.ok) return paid;
  if (!(await winOnce("party-bond", paid.authHash))) return fail(409, "That payment is being used by another request.");
  await sharedSet(`party-used:${paid.authHash}`, { claimHash }, 7 * 86400);
  const note = { ...claim, claimHash, mode: PARTY_BRIDGE_MODE, claimerEvm: signer.evm, pkKeccak: signer.pkKeccak, sigSha384: sigSha384(signer.sig), bondAuthHash: paid.authHash, bondSpendTx: paid.spendTx };
  const a = await anchorTopic(TOPIC_ID, note);
  return {
    ok: true,
    claim,
    claimHash,
    topicSequence: a.sequence,
    topicTx: a.tx,
    bondSpendTx: paid.spendTx,
    detail: `Claim open at main topic #${a.sequence}. Your ${claim.bondAmount} QVUSD bond is held by the gate treasury. Another wallet can challenge it for ${claim.challengeWindowSec} s; send it the claim number ${a.sequence}.`,
  };
}

export async function partyLoadClaim(seq: string): Promise<Ok | Fail> {
  const m = await topicMessage(seq);
  if (!m || m.note.v !== BRIDGE_FRAUD_SCHEMA || m.note.mode !== PARTY_BRIDGE_MODE) return fail(404, `Main topic #${seq} is not a two-wallet bridge claim.`);
  const claimHash = String(m.note.claimHash);
  const [resolved, finalized] = await Promise.all([laterNote(seq, BRIDGE_FRAUD_RESOLVE_SCHEMA, claimHash), laterNote(seq, BRIDGE_FINALIZE_SCHEMA, claimHash)]);
  const closesAt = m.ts + Number(m.note.challengeWindowSec);
  return { ok: true, claimSequence: seq, note: m.note, openedAt: m.ts, closesAt, open: Date.now() / 1000 < closesAt && !resolved && !finalized, resolvedSequence: resolved, finalizedSequence: finalized };
}

function claimFromNote(n: Record<string, unknown>): BridgeFraudClaim {
  return { v: BRIDGE_FRAUD_SCHEMA, chain: n.chain as BridgeFraudClaim["chain"], height: Number(n.height), blockHash: String(n.blockHash), claimer: String(n.claimer), bondAmount: Number(n.bondAmount), challengeWindowSec: Number(n.challengeWindowSec), nonce: String(n.nonce) };
}

export async function partyChallenge(body: Record<string, unknown>): Promise<Ok | Fail> {
  const seq = String(body.claimSequence ?? "");
  const m = await topicMessage(seq);
  if (!m || m.note.v !== BRIDGE_FRAUD_SCHEMA || m.note.mode !== PARTY_BRIDGE_MODE) return fail(404, `Main topic #${seq} is not a two-wallet bridge claim.`);
  const claim = claimFromNote(m.note);
  const claimHash = claimHashOf(claim);
  if (claimHash !== m.note.claimHash) return fail(409, "The claim on the topic does not hash to its claimHash.");
  const challenge = body.challenge as BridgeFraudChallenge;
  if (!challenge || challenge.v !== BRIDGE_FRAUD_CHALLENGE_SCHEMA || challenge.claimHash !== claimHash) return fail(400, "The challenge must name this claim's hash.");
  const signer = await checkSigner(body.evm, body.publicKeyHex, body.signatureHex, challengeCanonical(challenge));
  if (!signer.ok) return signer;
  if (signer.evm === String(m.note.claimerEvm) || signer.accountId === claim.claimer) return fail(403, "The claimer cannot challenge its own claim. Use a second wallet.");
  if (challenge.challenger !== signer.accountId) return fail(400, `challenge.challenger must be your account ${signer.accountId}.`);
  if (!isFraudulent(claim, challenge.conflictingBlockHash)) return fail(400, "Not a fraud proof: the conflicting hash must be 64 hex characters and differ from the claim.");
  if (Date.now() / 1000 > m.ts + claim.challengeWindowSec) return fail(410, "The challenge window closed. The claimer can take the bond back.");
  const prior = (await laterNote(seq, BRIDGE_FRAUD_RESOLVE_SCHEMA, claimHash)) ?? (await laterNote(seq, BRIDGE_FINALIZE_SCHEMA, claimHash));
  if (prior) return fail(409, `This claim was already settled at main topic #${prior}.`);
  if (await sharedGet(`bridge-settled:${claimHash}`).catch(() => undefined)) return fail(409, "This claim was already settled.");
  const won = await winOnce("bridge-settle", claimHash);
  if (!won) return fail(409, "This claim was already settled, or another request is settling it right now.");
  if (await sharedGet(`bridge-settled:${claimHash}`).catch(() => undefined)) return fail(409, "This claim was already settled.");
  const pay = await treasuryPay(signer.accountId, claim.bondAmount, "qvitrn/bridge-fraud bond to challenger", `bridge-settle:${claimHash}`);
  if (!pay.ok) return fail(502, `The bond payout returned ${pay.status}. Press retry.`);
  await sharedSet(`bridge-settled:${claimHash}`, { by: "challenge", payoutTx: pay.tx }, 7 * 86400);
  const note = { v: BRIDGE_FRAUD_RESOLVE_SCHEMA, mode: PARTY_BRIDGE_MODE, claimHash, claimSequence: seq, conflictingBlockHash: challenge.conflictingBlockHash, challenger: signer.accountId, challengerEvm: signer.evm, claimer: claim.claimer, pkKeccak: signer.pkKeccak, sigSha384: sigSha384(signer.sig), bondAmount: claim.bondAmount, payoutTx: pay.tx };
  const a = await anchorTopic(TOPIC_ID, note);
  return { ok: true, challenge, topicSequence: a.sequence, topicTx: a.tx, payoutTx: pay.tx, detail: `Fraud proof accepted. ${claim.bondAmount} QVUSD bond paid to your account ${signer.accountId}. Resolve at main topic #${a.sequence}.` };
}

export async function partyFinalize(body: Record<string, unknown>): Promise<Ok | Fail> {
  const seq = String(body.claimSequence ?? "");
  const m = await topicMessage(seq);
  if (!m || m.note.v !== BRIDGE_FRAUD_SCHEMA || m.note.mode !== PARTY_BRIDGE_MODE) return fail(404, `Main topic #${seq} is not a two-wallet bridge claim.`);
  const claim = claimFromNote(m.note);
  const claimHash = claimHashOf(claim);
  const signer = await checkSigner(body.evm, body.publicKeyHex, body.signatureHex, finalizeCanonical({ claimSequence: seq, claimer: claim.claimer, claimHash }));
  if (!signer.ok) return signer;
  if (signer.evm !== String(m.note.claimerEvm)) return fail(403, "Only the claimer can take the bond back.");
  if (Date.now() / 1000 <= m.ts + claim.challengeWindowSec) return fail(425, "The challenge window is still open.");
  const prior = (await laterNote(seq, BRIDGE_FRAUD_RESOLVE_SCHEMA, claimHash)) ?? (await laterNote(seq, BRIDGE_FINALIZE_SCHEMA, claimHash));
  if (prior) return fail(409, `This claim was already settled at main topic #${prior}.`);
  if (await sharedGet(`bridge-settled:${claimHash}`).catch(() => undefined)) return fail(409, "This claim was already settled.");
  const won = await winOnce("bridge-settle", claimHash);
  if (!won) return fail(409, "This claim was already settled, or another request is settling it right now.");
  if (await sharedGet(`bridge-settled:${claimHash}`).catch(() => undefined)) return fail(409, "This claim was already settled.");
  const pay = await treasuryPay(signer.accountId, claim.bondAmount, "qvitrn/bridge-fraud bond back to claimer", `bridge-settle:${claimHash}`);
  if (!pay.ok) return fail(502, `The bond refund returned ${pay.status}. Press retry.`);
  await sharedSet(`bridge-settled:${claimHash}`, { by: "finalize", payoutTx: pay.tx }, 7 * 86400);
  const a = await anchorTopic(TOPIC_ID, { v: BRIDGE_FINALIZE_SCHEMA, mode: PARTY_BRIDGE_MODE, claimHash, claimSequence: seq, claimer: claim.claimer, bondAmount: claim.bondAmount, payoutTx: pay.tx, sigSha384: sigSha384(signer.sig) });
  return { ok: true, topicSequence: a.sequence, topicTx: a.tx, payoutTx: pay.tx, detail: `No challenge in the window. ${claim.bondAmount} QVUSD bond returned to ${claim.claimer}.` };
}

// ---------------------------------------------------------------------------------------------
// Royalty: wallet A anchors a checkpoint and offers a royalty to wallet B (paid from A's credit);
// wallet B collects it with its own lattice signature.

export async function partyCheckpoint(body: Record<string, unknown>): Promise<Ok | Fail> {
  const checkpoint = body.checkpoint as RoyaltyCheckpoint;
  if (!checkpoint || checkpoint.v !== ROYALTY_GATE_CHECKPOINT_SCHEMA || !/^[0-9a-f]{64}$/.test(String(checkpoint.epochRoot))) return fail(400, "Send the checkpoint (epochRoot 64 hex).");
  const signer = await checkSigner(body.evm, body.publicKeyHex, body.signatureHex, checkpointCanonical(checkpoint));
  if (!signer.ok) return signer;
  const checkpointHash = checkpointHashOf(checkpoint);
  const a = await anchorTopic(TOPIC_ID, { ...checkpoint, checkpointHash, mode: PARTY_BRIDGE_MODE, payer: signer.accountId, payerEvm: signer.evm, pkKeccak: signer.pkKeccak, sigSha384: sigSha384(signer.sig) });
  return { ok: true, checkpoint, checkpointHash, topicSequence: a.sequence, topicTx: a.tx, detail: `Checkpoint anchored at main topic #${a.sequence}, signed by your bound lattice key.` };
}

export async function partyOffer(body: Record<string, unknown>): Promise<Ok | Fail> {
  const cpSeq = String(body.checkpointSequence ?? "");
  const cp = await topicMessage(cpSeq);
  if (!cp || cp.note.v !== ROYALTY_GATE_CHECKPOINT_SCHEMA || cp.note.mode !== PARTY_BRIDGE_MODE) return fail(404, `Main topic #${cpSeq} is not a two-wallet checkpoint.`);
  const payment = body.payment as RoyaltyGatePayment;
  if (!payment || payment.v !== ROYALTY_GATE_SCHEMA || payment.checkpointHash !== cp.note.checkpointHash) return fail(400, "The royalty must name this checkpoint's hash.");
  if (!Number.isInteger(payment.amount) || payment.amount < 1 || payment.amount > 2) return fail(400, "A royalty is 1 or 2 QVUSD.");
  const signer = await checkSigner(body.evm, body.publicKeyHex, body.signatureHex, royaltyGateCanonical(payment));
  if (!signer.ok) return signer;
  if (signer.evm !== String(cp.note.payerEvm)) return fail(403, "Only the wallet that anchored the checkpoint can offer a royalty on it.");
  const beneficiaryEvm = String(body.beneficiaryEvm ?? "").toLowerCase();
  if (!EVM_RE.test(beneficiaryEvm)) return fail(400, "Enter the other wallet's 0x address.");
  if (beneficiaryEvm === signer.evm) return fail(403, "The beneficiary must be a second wallet, not yours.");
  const b = await walletStatus(beneficiaryEvm).catch(() => null);
  if (!b?.bound || !b.accountId) return fail(409, "The beneficiary wallet is not set up yet. It must press Set up first.");
  if (payment.beneficiary !== b.accountId) return fail(400, `payment.beneficiary must be ${b.accountId}.`);
  const paid = await checkPayment(body.payAuthHash, signer.evm, "royalty", payment.amount, royaltyOfferRequest(payment.checkpointHash, payment.beneficiary, payment.nonce));
  if (!paid.ok) return paid;
  if (!(await winOnce("party-royalty", paid.authHash))) return fail(409, "That payment is being used by another request.");
  await sharedSet(`party-used:${paid.authHash}`, { checkpoint: payment.checkpointHash }, 7 * 86400);
  const a = await anchorTopic(TOPIC_ID, { v: ROYALTY_OFFER_SCHEMA, mode: PARTY_BRIDGE_MODE, checkpointHash: payment.checkpointHash, checkpointSequence: cpSeq, payer: signer.accountId, payerEvm: signer.evm, beneficiary: b.accountId, beneficiaryEvm, beneficiaryPk: b.pkKeccak, amount: payment.amount, nonce: payment.nonce, payAuthHash: paid.authHash, paySpendTx: paid.spendTx, sigSha384: sigSha384(signer.sig) });
  return { ok: true, offerSequence: a.sequence, topicTx: a.tx, paySpendTx: paid.spendTx, beneficiary: b.accountId, detail: `Royalty of ${payment.amount} QVUSD offered to ${b.accountId} at main topic #${a.sequence}. That wallet collects it with its own lattice key.` };
}

export async function partyLoadOffer(seq: string): Promise<Ok | Fail> {
  const m = await topicMessage(seq);
  if (!m || m.note.v !== ROYALTY_OFFER_SCHEMA) return fail(404, `Main topic #${seq} is not a royalty offer.`);
  const collected = await laterNote(seq, ROYALTY_COLLECT_SCHEMA, `"offerSequence":"${seq}"`);
  return { ok: true, offerSequence: seq, note: m.note, collectedSequence: collected };
}

export async function partyCollect(body: Record<string, unknown>): Promise<Ok | Fail> {
  const seq = String(body.offerSequence ?? "");
  const m = await topicMessage(seq);
  if (!m || m.note.v !== ROYALTY_OFFER_SCHEMA) return fail(404, `Main topic #${seq} is not a royalty offer.`);
  const beneficiary = String(m.note.beneficiary);
  const checkpointHash = String(m.note.checkpointHash);
  const signer = await checkSigner(body.evm, body.publicKeyHex, body.signatureHex, collectCanonical({ offerSequence: seq, beneficiary, checkpointHash }));
  if (!signer.ok) return signer;
  if (signer.evm !== String(m.note.beneficiaryEvm) || signer.accountId !== beneficiary) return fail(403, "Only the named beneficiary wallet can collect this royalty.");
  if (signer.pkKeccak !== String(m.note.beneficiaryPk)) return fail(401, "The beneficiary's bound key changed since the offer.");
  const cp = await topicMessage(String(m.note.checkpointSequence));
  if (!cp || cp.note.checkpointHash !== checkpointHash) return fail(409, "The checkpoint behind this royalty is missing from the topic, so it does not pay.");
  const prior = await laterNote(seq, ROYALTY_COLLECT_SCHEMA, `"offerSequence":"${seq}"`);
  if (prior) return fail(409, `Already collected at main topic #${prior}.`);
  if (await sharedGet(`royalty-collected:${seq}`).catch(() => undefined)) return fail(409, "Already collected.");
  if (!(await winOnce("royalty-collect", seq))) return fail(409, "Already collected, or another request is collecting it right now.");
  if (await sharedGet(`royalty-collected:${seq}`).catch(() => undefined)) return fail(409, "Already collected.");
  const amount = Number(m.note.amount);
  const pay = await treasuryPay(signer.accountId, amount, "qvitrn/royalty-gate collect", `royalty-collect:${seq}`);
  if (!pay.ok) return fail(502, `The royalty payout returned ${pay.status}. Press retry.`);
  await sharedSet(`royalty-collected:${seq}`, { payoutTx: pay.tx }, 7 * 86400);
  const a = await anchorTopic(TOPIC_ID, { v: ROYALTY_COLLECT_SCHEMA, mode: PARTY_BRIDGE_MODE, offerSequence: seq, checkpointSequence: String(m.note.checkpointSequence), checkpointHash, beneficiary, payer: String(m.note.payer), amount, payoutTx: pay.tx, pkKeccak: signer.pkKeccak, sigSha384: sigSha384(signer.sig) });
  return { ok: true, topicSequence: a.sequence, topicTx: a.tx, payoutTx: pay.tx, amount, detail: `Collected ${amount} QVUSD into ${beneficiary}. The checkpoint at main topic #${m.note.checkpointSequence} exists, so the royalty paid. Collect receipt at #${a.sequence}.` };
}
