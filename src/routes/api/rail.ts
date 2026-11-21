import { createFileRoute } from "@tanstack/react-router";
import { asChain } from "@/lib/actionguard/seats/ids.mjs";
import { isLiveRequested, railJson, sameOrigin, type RailBody } from "@/lib/actionguard/seats/guard.server";
import { handleMidnightRail } from "@/lib/actionguard/seats/midnight/http.server";
import { handleStarknetRail } from "@/lib/actionguard/seats/starknet/http.server";
import { handleHederaRail } from "@/lib/actionguard/seats/hedera/http.server";
import { anchorMidnight } from "@/lib/actionguard/seats/midnight/anchor.server";
import { anchorStarknet } from "@/lib/actionguard/seats/starknet/anchor.server";
import { anchorHedera } from "@/lib/actionguard/seats/hedera/anchor.server";
import { buildIntent, canonicalIntent, intentDigest, sealIntent, verifyIntent, type Rail } from "@/lib/qvitrn/pq-bridge";

export const config = { maxDuration: 300 };

async function writeLeg(chain: Rail, digest: string, label: string, units: bigint, live: boolean) {
  if (chain === "midnight") return anchorMidnight({ kind: "bridge", seat: "1", digest, label, units, live });
  if (chain === "starknet") return anchorStarknet({ kind: "bridge", seat: "2", digest, label, units, live });
  return anchorHedera({ kind: "bridge", seat: "3", digest, label, units, live });
}

async function bridge(request: Request, body: RailBody) {
  if (!sameOrigin(request)) return railJson({ ok: false, writes: [], detail: "This request did not come from this site." }, 403);
  const built = buildIntent(body);
  if (!built.ok) return railJson({ ok: false, writes: [], detail: built.detail }, 400);
  const intent = built.intent;
  const sealed = body.signature && body.publicKey
    ? { digest: intentDigest(intent), signature: body.signature, publicKey: body.publicKey }
    : sealIntent(intent);
  const digest = sealed.digest;
  const verified = verifyIntent(intent, sealed.signature, sealed.publicKey);
  if (!verified) {
    return railJson({ ok: false, writes: [], verified: false, digest, canonical: canonicalIntent(intent), detail: "ML-DSA-65 verification failed. No rail was written." }, 400);
  }
  const live = isLiveRequested(body);
  const preview = {
    ok: true,
    verified: true,
    dryRun: !live,
    mainnet: false,
    atomic: false,
    intent,
    canonical: canonicalIntent(intent),
    digest,
    signature: sealed.signature,
    publicKey: sealed.publicKey,
    writes: [] as Awaited<ReturnType<typeof writeLeg>>[],
    detail: "The three rails keep different test units. A dry run writes nothing. A live move is not atomic: a failed leg is not rolled back.",
  };
  if (!live) return railJson(preview);
  const legs = await Promise.all([
    writeLeg(intent.source, digest, `lock ${intent.amount}`, BigInt(intent.amount), true),
    writeLeg(intent.dest, digest, `mint-note ${intent.amount}`, BigInt(intent.amount), true),
    writeLeg(intent.witness, digest, `witness ${intent.amount}`, BigInt(intent.amount), true),
  ]);
  const landed = legs.filter((leg) => leg.ok).length;
  return railJson({
    ...preview,
    dryRun: false,
    writes: legs,
    ok: landed === legs.length,
    partial: landed > 0 && landed < legs.length,
    detail: landed === legs.length
      ? "All three rails recorded this same digest. They are still different test units, and the move is not an atomic cross-chain settlement."
      : landed === 0
        ? "No rail recorded the digest. You can retry this nonce. Nothing was rolled back because nothing landed."
        : "At least one rail did not record the digest. Nothing was rolled back.",
  });
}

export const Route = createFileRoute("/api/rail")({
  server: {
    handlers: {
      GET: async () => railJson({ ok: true, mainnet: false, bridge: "/bridge", rails: ["/api/rail/midnight", "/api/rail/starknet", "/api/rail/hedera"], networks: ["Midnight Preview", "Starknet Sepolia", "Hedera testnet"] }),
      POST: async ({ request }) => {
        let body: RailBody;
        try { body = (await request.json()) as RailBody; } catch { return railJson({ ok: false, detail: "The request was not JSON." }, 400); }
        if (body.op === "bridge") return bridge(request, body);
        const chain = asChain(body.chain || body.seat);
        if (!chain) return railJson({ ok: false, detail: "Pick Midnight, Starknet, or Hedera." }, 400);
        const forwarded = new Request(request.url.replace(/\/api\/rail(?:\?.*)?$/, `/api/rail/${chain}`), {
          method: "POST",
          headers: request.headers,
          body: JSON.stringify({ ...body, chain, seat: chain === "midnight" ? "1" : chain === "starknet" ? "2" : "3" }),
        });
        if (chain === "midnight") return handleMidnightRail(forwarded);
        if (chain === "starknet") return handleStarknetRail(forwarded);
        return handleHederaRail(forwarded);
      },
    },
  },
});
