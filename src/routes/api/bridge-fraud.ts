import { createFileRoute } from "@tanstack/react-router";
import {
  challengeBridgeFraud,
  openBridgeFraudClaim,
  deskRunClaim,
  deskRunChallenge,
} from "@/lib/qvitrn/bridge-fraud.server";
import {
  BRIDGE_FRAUD_HONESTY,
  type BridgeFraudChallenge,
  type BridgeFraudClaim,
} from "@/lib/qvitrn/bridge-fraud";
import { DESK_WALLETS, deskWalletById } from "@/lib/qvitrn/desk-wallets";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export const Route = createFileRoute("/api/bridge-fraud")({
  server: {
    handlers: {
      GET: async () =>
        json({ ok: true, honesty: BRIDGE_FRAUD_HONESTY, prototype: true, noTvl: true, deskWallets: DESK_WALLETS }),
      POST: async ({ request }) => {
        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return json({ ok: false, detail: "Parse error." }, 400);
        }
        const op = String(body.op ?? "");
        if (op === "claim") {
          const result = await openBridgeFraudClaim({ claim: body.claim as BridgeFraudClaim });
          return json({ ...result, mode: body.mode ? String(body.mode) : "optimistic-fraud" }, result.ok ? 200 : 400);
        }
        if (op === "challenge") {
          const result = await challengeBridgeFraud({
            claim: body.claim as BridgeFraudClaim,
            challenge: body.challenge as BridgeFraudChallenge,
            signatureHex: String(body.signatureHex ?? ""),
            pkHex: String(body.pkHex ?? ""),
            challengerAccountId: String(body.challengerAccountId ?? ""),
          });
          return json({ ...result, mode: body.mode ? String(body.mode) : "optimistic-fraud" }, result.ok ? 200 : 400);
        }
        if (op === "desk-claim") {
          const wallet = deskWalletById(String(body.walletId ?? "")) ?? DESK_WALLETS[0];
          const result = await deskRunClaim({
            chain: body.chain === "bitcoin-testnet" ? "bitcoin-testnet" : "ethereum-sepolia",
            height: body.height !== undefined ? Number(body.height) : undefined,
            blockHash: body.blockHash ? String(body.blockHash) : undefined,
            bondAmount: body.bondAmount !== undefined ? Number(body.bondAmount) : 1,
            challengeWindowSec: body.challengeWindowSec !== undefined ? Number(body.challengeWindowSec) : 60,
            nonce: body.nonce ? String(body.nonce) : undefined,
            signerType: String(body.signerType ?? wallet.signerType),
          });
          return json(
            { ...result, mode: "optimistic-fraud", walletId: wallet.id, challengerAccountId: wallet.accountId },
            result.ok ? 200 : 400,
          );
        }
        if (op === "desk-challenge") {
          const wallet = deskWalletById(String(body.walletId ?? "")) ?? DESK_WALLETS[0];
          const result = await deskRunChallenge({
            claim: body.claim as BridgeFraudClaim,
            challengerAccountId: String(body.challengerAccountId ?? wallet.accountId),
            conflictingBlockHash: body.conflictingBlockHash ? String(body.conflictingBlockHash) : undefined,
            nonce: body.nonce ? String(body.nonce) : undefined,
            signerType: String(body.signerType ?? wallet.signerType),
          });
          return json(
            { ...result, mode: "optimistic-fraud", walletId: wallet.id },
            result.ok ? 200 : 400,
          );
        }
        return json({ ok: false, detail: "op must be claim | challenge | desk-claim | desk-challenge." }, 400);
      },
    },
  },
});
