import { createFileRoute } from "@tanstack/react-router";
import {
  anchorRoyaltyCheckpoint,
  payRoyaltyBehindCheckpoint,
  deskRunCheckpoint,
  deskRunPay,
} from "@/lib/qvitrn/royalty-gate.server";
import { ROYALTY_GATE_HONESTY, type RoyaltyCheckpoint } from "@/lib/qvitrn/royalty-gate";
import { DESK_WALLETS, deskWalletById } from "@/lib/qvitrn/desk-wallets";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export const Route = createFileRoute("/api/royalty-gate")({
  server: {
    handlers: {
      GET: async () =>
        json({ ok: true, honesty: ROYALTY_GATE_HONESTY, prototype: true, noTvl: true, deskWallets: DESK_WALLETS, modes: ["desk-wallet (default)", "two-wallet"] }),
      POST: async ({ request }) => {
        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return json({ ok: false, detail: "Parse error." }, 400);
        }
        const op = String(body.op ?? "");
        if (op === "checkpoint") {
          const checkpoint = body.checkpoint as RoyaltyCheckpoint;
          const result = await anchorRoyaltyCheckpoint({
            checkpoint,
            signatureHex: String(body.signatureHex ?? ""),
            pkHex: String(body.pkHex ?? ""),
          });
          return json({ ...result, mode: body.mode ? String(body.mode) : "checkpoint-gated" }, result.ok ? 200 : 400);
        }
        if (op === "pay") {
          const result = await payRoyaltyBehindCheckpoint({
            checkpoint: body.checkpoint as RoyaltyCheckpoint,
            checkpointSequence: String(body.checkpointSequence ?? ""),
            beneficiary: String(body.beneficiary ?? ""),
            amount: Number(body.amount),
            nonce: String(body.nonce ?? ""),
            signatureHex: String(body.signatureHex ?? ""),
            pkHex: String(body.pkHex ?? ""),
          });
          return json({ ...result, mode: body.mode ? String(body.mode) : "checkpoint-gated" }, result.ok ? 200 : 400);
        }
        if (op === "desk-checkpoint") {
          const wallet = deskWalletById(String(body.walletId ?? "")) ?? DESK_WALLETS[0];
          const result = await deskRunCheckpoint({
            epoch: body.epoch !== undefined ? Number(body.epoch) : undefined,
            epochRoot: body.epochRoot ? String(body.epochRoot) : undefined,
            priorSequence: body.priorSequence === null ? null : body.priorSequence ? String(body.priorSequence) : null,
            nonce: body.nonce ? String(body.nonce) : undefined,
            signerType: String(body.signerType ?? wallet.signerType),
          });
          return json(
            { ...result, mode: "checkpoint-gated", walletId: wallet.id, beneficiary: wallet.accountId },
            result.ok ? 200 : 400,
          );
        }
        if (op === "desk-pay") {
          const wallet = deskWalletById(String(body.walletId ?? "")) ?? DESK_WALLETS[0];
          const result = await deskRunPay({
            checkpoint: body.checkpoint as RoyaltyCheckpoint,
            checkpointSequence: String(body.checkpointSequence ?? ""),
            beneficiary: String(body.beneficiary ?? wallet.accountId),
            amount: body.amount !== undefined ? Number(body.amount) : 1,
            nonce: body.nonce ? String(body.nonce) : undefined,
            signerType: String(body.signerType ?? wallet.signerType),
          });
          return json(
            { ...result, mode: "checkpoint-gated", walletId: wallet.id },
            result.ok ? 200 : 400,
          );
        }
        if (op.startsWith("party-")) {
          // Two-wallet mode (additive): a second real user wallet is the beneficiary and collects with its own key.
          const { partyCheckpoint, partyCollect, partyLoadOffer, partyOffer } = await import("@/lib/qvitrn/party.server");
          const r =
            op === "party-checkpoint" ? await partyCheckpoint(body) : op === "party-offer" ? await partyOffer(body) : op === "party-collect" ? await partyCollect(body) : op === "party-load-offer" ? await partyLoadOffer(String(body.offerSequence ?? "")) : null;
          if (!r) return json({ ok: false, detail: "op must be party-checkpoint | party-offer | party-load-offer | party-collect." }, 400);
          return json({ ...r, mode: "two-wallet" }, r.ok ? 200 : (r as { status: number }).status);
        }
        return json({ ok: false, detail: "op must be checkpoint | pay | desk-checkpoint | desk-pay | party-checkpoint | party-offer | party-load-offer | party-collect." }, 400);
      },
    },
  },
});
