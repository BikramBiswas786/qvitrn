import { OPERATOR_ID, TOPIC_ID } from "./constants";
import {
  AUCTION2_COMMIT_SCHEMA,
  AUCTION2_DRAW_SCHEMA,
  AUCTION2_HONESTY,
  AUCTION2_REVEAL_SCHEMA,
  bidCommitmentOf,
  mixDrawSeed,
  pickWinner,
  pqSeedFromSignature,
  seedCommitCanonical,
  verifyPqSeedSig,
  type Auction2BidReveal,
  utf8,
} from "./auction2";

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
const DRAND = "https://api.drand.sh/public";

function operatorKeyHex(): string {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

type SdkClient = {
  close(): void;
  setOperator(...args: unknown[]): unknown;
  setDefaultMaxTransactionFee(...args: unknown[]): unknown;
};

async function withOperatorClient<T>(
  fn: (sdk: typeof import("@hiero-ledger/sdk"), client: SdkClient) => Promise<T>,
): Promise<T> {
  const sdk = await import("@hiero-ledger/sdk");
  const client = sdk.Client.forTestnet() as unknown as SdkClient;
  client.setOperator(
    sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
    sdk.PrivateKey.fromStringECDSA(operatorKeyHex()),
  );
  client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
  try {
    return await fn(sdk, client);
  } finally {
    client.close();
  }
}

export async function fetchDrandLatest(): Promise<
  | { ok: true; round: number; randomness: string; signature: string; qrng: false }
  | { ok: false; detail: string }
> {
  const urls = [`${DRAND}/latest`, "https://drand.cloudflare.com/public/latest"];
  let last = "drand unreachable";
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "qvitrn-auction2/1" },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) {
        last = `drand HTTP ${res.status}`;
        continue;
      }
      const body = (await res.json()) as { round: number; randomness?: string; signature: string };
      let randomness = (body.randomness ?? "").toLowerCase();
      if (!randomness && body.signature) {
        const { createHash } = await import("node:crypto");
        randomness = createHash("sha256").update(Buffer.from(body.signature, "hex")).digest("hex");
      }
      if (!body.round || !randomness) {
        last = "drand body incomplete";
        continue;
      }
      return {
        ok: true,
        round: body.round,
        randomness,
        signature: body.signature,
        qrng: false,
      };
    } catch (err) {
      last = String(err instanceof Error ? err.message : err).slice(0, 200);
    }
  }
  return { ok: false, detail: last };
}

/** One specific drand round (the round the bidder signed over), so the draw is stable. */
export async function fetchDrandRound(round: number): Promise<
  | { ok: true; round: number; randomness: string; signature: string; qrng: false }
  | { ok: false; detail: string }
> {
  const latest = await fetchDrandLatest();
  if (!latest.ok) return latest;
  if (round === latest.round) return latest;
  // drand mainnet emits one round every 30 s. Allow the last 20 rounds (10 min) so a slow wallet
  // still finishes, but a bidder cannot shop through old rounds for a better seed.
  if (round > latest.round || latest.round - round > 20) {
    return { ok: false, detail: `drand round ${round} is not recent (latest ${latest.round}). Load drand again and re-sign.` };
  }
  for (const base of [DRAND, "https://drand.cloudflare.com/public"]) {
    try {
      const res = await fetch(`${base}/${round}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
      if (!res.ok) continue;
      const body = (await res.json()) as { round: number; randomness?: string; signature: string };
      let randomness = (body.randomness ?? "").toLowerCase();
      if (!randomness && body.signature) {
        const { createHash } = await import("node:crypto");
        randomness = createHash("sha256").update(Buffer.from(body.signature, "hex")).digest("hex");
      }
      if (body.round === round && randomness) return { ok: true, round, randomness, signature: body.signature, qrng: false };
    } catch {
      // try the next relay
    }
  }
  return { ok: false, detail: `drand round ${round} could not be fetched.` };
}

export async function anchorAuction2Note(note: Record<string, unknown>): Promise<
  | { ok: true; topicSequence: string; topicTx: string }
  | { ok: false; detail: string }
> {
  if (!operatorKeyHex()) return { ok: false, detail: "Operator key not loaded." };
  const message = JSON.stringify(note);
  if (Buffer.byteLength(message) > 1024) return { ok: false, detail: "Note exceeds HCS 1024-byte limit." };
  try {
    return await withOperatorClient(async (sdk, client) => {
      const submit = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(message)
        .execute(client as never);
      const receipt = await submit.getReceipt(client as never);
      if (receipt.status.toString() !== "SUCCESS") throw new Error(receipt.status.toString());
      return {
        ok: true as const,
        topicSequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : "",
        topicTx: submit.transactionId.toString(),
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

export async function runAuction2Draw(input: {
  auctionId: string;
  reveals: Auction2BidReveal[];
  commitments: { accountId: string; commitment: string }[];
  pqPkHex: string;
  pqSignatureHex: string;
  /** Optional certified slot hex; qrng forced false unless CERTIFIED_QRNG=1 and slot present. */
  certifiedSlot?: string | null;
  /** The drand round the seed-commit was signed over. Without it the latest round is used. */
  drandRound?: number;
}): Promise<
  | {
      ok: true;
      drandRound: number;
      mixedSeed: string;
      pqSeed: string;
      qrng: false;
      winner: Auction2BidReveal;
      topicSequence: string;
      topicTx: string;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  // Verify each reveal matches a commitment
  for (const r of input.reveals) {
    if (r.v !== AUCTION2_REVEAL_SCHEMA) return { ok: false, detail: "Bad reveal schema." };
    const want = bidCommitmentOf(r);
    const hit = input.commitments.find((c) => c.accountId === r.accountId && c.commitment === want);
    if (!hit) return { ok: false, detail: `No matching commitment for ${r.accountId}.` };
  }

  const drand = Number.isInteger(input.drandRound) && (input.drandRound as number) > 0 ? await fetchDrandRound(input.drandRound as number) : await fetchDrandLatest();
  if (!drand.ok) return drand;

  const certifiedSlot = input.certifiedSlot ?? null;
  const qrng = false; // stay false unless real certified source — never flip without CERTIFIED_QRNG
  if (process.env.CERTIFIED_QRNG === "1" && certifiedSlot) {
    // Still document: we do not flip qrng without an audited certificate verifier.
  }

  const seedCanon = seedCommitCanonical({
    auctionId: input.auctionId,
    drandRound: drand.round,
    drandRandomness: drand.randomness,
    certifiedSlot,
    qrng,
  });
  const msg = utf8(seedCanon);
  if (!verifyPqSeedSig({ message: msg, signatureHex: input.pqSignatureHex, pkHex: input.pqPkHex })) {
    return {
      ok: false,
      detail: `ML-DSA-65 seed-commit signature failed for drand round ${drand.round}. Sign the seed canonical for this exact round (the page does this when you press Load drand, then Seed, then Draw).`,
    };
  }
  const pqSeed = pqSeedFromSignature(input.pqSignatureHex);
  const mixedSeed = mixDrawSeed({
    drandRandomness: drand.randomness,
    pqSeed,
    certifiedSlot,
  });
  const winner = pickWinner({ mixedSeed, reveals: input.reveals });
  if (!winner.ok) return winner;

  const note = {
    v: AUCTION2_DRAW_SCHEMA,
    auctionId: input.auctionId,
    drandRound: drand.round,
    drandRandomness: drand.randomness,
    certifiedSlot,
    qrng: false,
    pqSeed,
    mixedSeed,
    winnerAccountId: winner.winner.accountId,
    winnerPrice: winner.winner.price,
    winnerSize: winner.winner.size,
    winnerScore: winner.score,
    honesty: "dual-path-drand-plus-mldsa65-sig-hash-not-formal-vrf",
  };
  const anchored = await anchorAuction2Note(note);
  if (!anchored.ok) return anchored;

  return {
    ok: true,
    drandRound: drand.round,
    mixedSeed,
    pqSeed,
    qrng: false,
    winner: winner.winner,
    topicSequence: anchored.topicSequence,
    topicTx: anchored.topicTx,
    honesty: AUCTION2_HONESTY,
    detail: winner.detail,
  };
}

export async function readAuction2(sequence: string): Promise<
  | { ok: true; sequence: number; note: Record<string, unknown>; detail: string }
  | { ok: false; detail: string }
> {
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Bad sequence." };
  try {
    const res = await fetch(`${MIRROR}/topics/${TOPIC_ID}/messages/${sequence}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn-auction2/1" },
    });
    if (!res.ok) return { ok: false, detail: `Mirror HTTP ${res.status}` };
    const row = (await res.json()) as { sequence_number: number; message: string };
    const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as Record<string, unknown>;
    const allowed = [AUCTION2_COMMIT_SCHEMA, AUCTION2_REVEAL_SCHEMA, AUCTION2_DRAW_SCHEMA];
    if (!allowed.includes(String(note.v))) return { ok: false, detail: "Not an auction2 note." };
    return { ok: true, sequence: row.sequence_number, note, detail: "Auction2 note on the mirror." };
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }
}
