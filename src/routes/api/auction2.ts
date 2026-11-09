import { createFileRoute } from "@tanstack/react-router";
import { fetchDrandLatest, readAuction2, runAuction2Draw, anchorAuction2Note } from "@/lib/qvitrn/auction2.server";
import {
  AUCTION2_COMMIT_SCHEMA,
  AUCTION2_HONESTY,
  AUCTION2_REVEAL_SCHEMA,
  bidCommitmentOf,
  bidRevealCanonical,
  seedCommitCanonical,
  type Auction2BidReveal,
} from "@/lib/qvitrn/auction2";
import { sha384Text } from "@/lib/qvitrn/hash";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export const Route = createFileRoute("/api/auction2")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const sequence = url.searchParams.get("sequence");
        if (sequence) {
          const read = await readAuction2(sequence);
          return json(read, read.ok ? 200 : 404);
        }
        const drand = await fetchDrandLatest();
        return json({ ...drand, honesty: AUCTION2_HONESTY, qrng: false });
      },
      POST: async ({ request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return json({ ok: false, detail: "Parse error." }, 400);
        }
        if (!body || typeof body !== "object") return json({ ok: false, detail: "Invalid request." }, 400);
        const msg = body as Record<string, unknown>;
        const op = String(msg.op ?? "");

        if (op === "seed-canonical") {
          const auctionId = String(msg.auctionId ?? "");
          const drandRound = Number(msg.drandRound);
          const drandRandomness = String(msg.drandRandomness ?? "");
          const certifiedSlot = msg.certifiedSlot == null ? null : String(msg.certifiedSlot);
          if (!auctionId || !Number.isInteger(drandRound) || !drandRandomness) {
            return json({ ok: false, detail: "auctionId, drandRound, drandRandomness required." }, 400);
          }
          const canonical = seedCommitCanonical({
            auctionId,
            drandRound,
            drandRandomness,
            certifiedSlot,
            qrng: false,
          });
          return json({
            ok: true,
            canonical,
            hash: sha384Text(canonical),
            honesty: "Sign this canonical with ML-DSA-65; pqSeed = SHA-384(sig). Not a formal VRF.",
          });
        }

        if (op === "commit") {
          const auctionId = String(msg.auctionId ?? "");
          const accountId = String(msg.accountId ?? "");
          const commitment = String(msg.commitment ?? "").toLowerCase();
          const pkSha384 = String(msg.pkSha384 ?? "").toLowerCase();
          if (!auctionId || !accountId || !/^[0-9a-f]{96}$/.test(commitment)) {
            return json({ ok: false, detail: "auctionId, accountId, commitment (sha384 hex) required." }, 400);
          }
          const note = {
            v: AUCTION2_COMMIT_SCHEMA,
            auctionId,
            accountId,
            commitment,
            pkSha384,
          };
          const anchored = await anchorAuction2Note(note);
          if (!anchored.ok) return json(anchored, 400);
          return json({ ...anchored, ok: true, note, mode: "dual-path" });
        }

        if (op === "preview-commitment") {
          const reveal = msg.reveal as Auction2BidReveal | undefined;
          if (!reveal || reveal.v !== AUCTION2_REVEAL_SCHEMA) {
            return json({ ok: false, detail: "reveal with auction2-reveal@1 required." }, 400);
          }
          return json({
            ok: true,
            canonical: bidRevealCanonical(reveal),
            commitment: bidCommitmentOf(reveal),
          });
        }

        if (op === "draw") {
          const auctionId = String(msg.auctionId ?? "");
          const reveals = (msg.reveals ?? []) as Auction2BidReveal[];
          const commitments = (msg.commitments ?? []) as { accountId: string; commitment: string }[];
          const pqPkHex = String(msg.pqPkHex ?? "");
          const pqSignatureHex = String(msg.pqSignatureHex ?? "");
          const certifiedSlot = msg.certifiedSlot == null ? null : String(msg.certifiedSlot);
          if (!auctionId || !Array.isArray(reveals) || reveals.length === 0) {
            return json({ ok: false, detail: "auctionId and reveals required." }, 400);
          }
          const result = await runAuction2Draw({
            auctionId,
            reveals,
            commitments,
            pqPkHex,
            pqSignatureHex,
            certifiedSlot,
            drandRound: Number.isInteger(Number(msg.drandRound)) && Number(msg.drandRound) > 0 ? Number(msg.drandRound) : undefined,
          });
          return json({ ...result, mode: "dual-path" }, result.ok ? 200 : 400);
        }

        return json({ ok: false, detail: "op must be seed-canonical | commit | preview-commitment | draw." }, 400);
      },
    },
  },
});
