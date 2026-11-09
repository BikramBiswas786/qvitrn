/** Browser side of the two-wallet modes on /bridge-fraud and /royalty-gate. */
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { toHex, utf8 } from "./bytes";
import { BRIDGE_FRAUD_CHALLENGE_SCHEMA, BRIDGE_FRAUD_SCHEMA, challengeCanonical, claimCanonical, claimHashOf, type BridgeFraudChallenge, type BridgeFraudClaim } from "./bridge-fraud";
import { TOKEN_ID } from "./constants";
import { gateStatus, payCredit, pqKeysFor, refundCredit } from "./onboard-browser";
import { bridgeBondRequest, collectCanonical, finalizeCanonical, royaltyOfferRequest } from "./party";
import { checkpointCanonical, ROYALTY_GATE_CHECKPOINT_SCHEMA, ROYALTY_GATE_SCHEMA, royaltyGateCanonical, type RoyaltyCheckpoint, type RoyaltyGatePayment } from "./royalty-gate";

export type PartyResult = { ok: boolean; detail: string; [k: string]: unknown };

const rndHex = (n: number) => toHex(crypto.getRandomValues(new Uint8Array(n)));
const tag = (p: string) => `${p}${Date.now().toString(36).slice(-6)}${rndHex(2)}`;

function sign(evm: string, message: string) {
  const keys = pqKeysFor(evm.toLowerCase());
  return { publicKeyHex: toHex(keys.publicKey), signatureHex: toHex(ml_dsa65.sign(utf8(message), keys.secretKey)) };
}

async function post(path: string, body: unknown): Promise<PartyResult> {
  for (let i = 0; i < 3; i++) {
    const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) }).catch(() => null);
    if (!res) continue;
    const b = (await res.json().catch(() => ({ ok: false, detail: `HTTP ${res.status}` }))) as PartyResult;
    if (res.status === 503) {
      await new Promise((r) => setTimeout(r, 3000));
      continue;
    }
    return b;
  }
  return { ok: false, detail: "The desk did not answer." };
}

// --- bridge -----------------------------------------------------------------------------------

export async function bridgeClaim(evm: string, accountId: string, opts: { chain: BridgeFraudClaim["chain"]; bond: number; windowSec: number }, onStep?: (s: string) => void): Promise<PartyResult> {
  const claim: BridgeFraudClaim = {
    v: BRIDGE_FRAUD_SCHEMA,
    chain: opts.chain,
    height: 9_000_000 + Math.floor(Math.random() * 100_000),
    blockHash: rndHex(32),
    claimer: accountId,
    bondAmount: opts.bond,
    challengeWindowSec: opts.windowSec,
    nonce: tag("bf"),
  };
  const claimHash = claimHashOf(claim);
  onStep?.(`Paying the ${opts.bond} QVUSD bond from your credit (lattice-signed)`);
  const paid = await payCredit(evm, "bridge", bridgeBondRequest(claimHash), opts.bond);
  onStep?.("Signing the claim with your lattice key and opening it");
  const r = await post("/api/bridge-fraud", { op: "party-claim", evm, claim, bondAuthHash: paid.authHash, ...sign(evm, claimCanonical(claim)) });
  if (!r.ok) {
    const back = await refundCredit(evm, paid.authHash, `bridge claim refused: ${r.detail}`);
    return { ...r, refund: back };
  }
  return { ...r, paid };
}

export async function bridgeLoad(claimSequence: string): Promise<PartyResult> {
  return post("/api/bridge-fraud", { op: "party-load", claimSequence });
}

export async function bridgeChallenge(evm: string, accountId: string, claimSequence: string, onStep?: (s: string) => void): Promise<PartyResult> {
  onStep?.(`Reading claim #${claimSequence} from the mirror`);
  const loaded = await bridgeLoad(claimSequence);
  if (!loaded.ok) return loaded;
  const note = loaded.note as Record<string, unknown>;
  let conflicting = rndHex(32);
  if (conflicting === String(note.blockHash)) conflicting = rndHex(32);
  const challenge: BridgeFraudChallenge = { v: BRIDGE_FRAUD_CHALLENGE_SCHEMA, claimHash: String(note.claimHash), conflictingBlockHash: conflicting, challenger: accountId, nonce: tag("ch") };
  onStep?.("Signing the fraud proof with your lattice key");
  return post("/api/bridge-fraud", { op: "party-challenge", evm, claimSequence, challenge, ...sign(evm, challengeCanonical(challenge)) });
}

export async function bridgeFinalize(evm: string, claimSequence: string): Promise<PartyResult> {
  const loaded = await bridgeLoad(claimSequence);
  if (!loaded.ok) return loaded;
  const note = loaded.note as Record<string, unknown>;
  return post("/api/bridge-fraud", { op: "party-finalize", evm, claimSequence, ...sign(evm, finalizeCanonical({ claimSequence, claimer: String(note.claimer), claimHash: String(note.claimHash) })) });
}

// --- royalty ----------------------------------------------------------------------------------

export async function royaltyCheckpoint(evm: string, epoch: number): Promise<PartyResult> {
  const checkpoint: RoyaltyCheckpoint = { v: ROYALTY_GATE_CHECKPOINT_SCHEMA, epoch, epochRoot: rndHex(32), priorSequence: null, nonce: tag("cp") };
  return post("/api/royalty-gate", { op: "party-checkpoint", evm, checkpoint, ...sign(evm, checkpointCanonical(checkpoint)) });
}

export async function royaltyOffer(evm: string, checkpointSequence: string, checkpointHash: string, beneficiaryEvm: string, amount: number, onStep?: (s: string) => void): Promise<PartyResult> {
  const b = beneficiaryEvm.trim().toLowerCase();
  onStep?.("Looking up the other wallet");
  const st = await gateStatus(b).catch(() => null);
  if (!st?.status?.onboarded || !st.status.accountId) return { ok: false, detail: "The other wallet is not set up yet. It must connect and press Set up first." };
  const payment: RoyaltyGatePayment = { v: ROYALTY_GATE_SCHEMA, checkpointHash, beneficiary: st.status.accountId, amount, tokenId: TOKEN_ID, nonce: tag("ry") };
  onStep?.(`Paying ${amount} QVUSD of royalty from your credit (lattice-signed)`);
  const paid = await payCredit(evm, "royalty", royaltyOfferRequest(checkpointHash, payment.beneficiary, payment.nonce), amount);
  onStep?.("Signing the royalty offer");
  const r = await post("/api/royalty-gate", { op: "party-offer", evm, checkpointSequence, payment, beneficiaryEvm: b, payAuthHash: paid.authHash, ...sign(evm, royaltyGateCanonical(payment)) });
  if (!r.ok) {
    const back = await refundCredit(evm, paid.authHash, `royalty offer refused: ${r.detail}`);
    return { ...r, refund: back };
  }
  return { ...r, paid };
}

export async function royaltyLoadOffer(offerSequence: string): Promise<PartyResult> {
  return post("/api/royalty-gate", { op: "party-load-offer", offerSequence });
}

export async function royaltyCollect(evm: string, offerSequence: string): Promise<PartyResult> {
  const loaded = await royaltyLoadOffer(offerSequence);
  if (!loaded.ok) return loaded;
  const note = loaded.note as Record<string, unknown>;
  return post("/api/royalty-gate", { op: "party-collect", evm, offerSequence, ...sign(evm, collectCanonical({ offerSequence, beneficiary: String(note.beneficiary), checkpointHash: String(note.checkpointHash) })) });
}
