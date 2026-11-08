import { createFileRoute } from "@tanstack/react-router";
import { OPERATOR_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import {
  FALCON_HYBRID_HONESTY,
  FALCON_HYBRID_MODES,
  buildFalconHybridCover,
  falconHybridMessage,
  isFalconHybridMode,
} from "@/lib/qvitrn/falcon-hybrid";
import { fromHex } from "@/lib/qvitrn/bytes";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
function opKey() {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

export const Route = createFileRoute("/api/falcon-hybrid-stamp")({
  server: {
    handlers: {
      GET: async () =>
        json({
          ok: true,
          modes: FALCON_HYBRID_MODES.map((m) => m.id),
          honesty: FALCON_HYBRID_HONESTY,
          note: "Additive to mldsa65, hybrid-mldsa65-slh128f, falcon-512/1024. Round-3 Falcon — not FIPS 206.",
        }),
      POST: async ({ request }) => {
        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return json({ ok: false, detail: "Parse error." }, 400);
        }
        const mode = String(body.mode ?? "hybrid-falcon512-slh128f");
        if (!isFalconHybridMode(mode)) {
          return json({ ok: false, detail: "mode must be hybrid-falcon512-slh128f or hybrid-falcon512-mldsa65." }, 400);
        }
        const purpose = String(body.purpose ?? "falcon-hybrid-stamp").slice(0, 160);
        const page = String(body.page ?? "stamp").slice(0, 32);
        const messageHex = typeof body.messageHex === "string" ? body.messageHex : "";
        try {
          const message = messageHex ? fromHex(messageHex) : falconHybridMessage(purpose);
          const cover = await buildFalconHybridCover({ mode, message, purpose });
          if (!opKey()) {
            return json({
              ok: true,
              anchored: false,
              ...cover,
              detail: "Falcon hybrid built; operator key missing — not anchored.",
            });
          }
          const sdk = await import("@hiero-ledger/sdk");
          const client = sdk.Client.forTestnet();
          client.setOperator(
            sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
            sdk.PrivateKey.fromStringECDSA(opKey()),
          );
          client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
          const note = {
            v: page === "ladder" ? "q-vitrn/ladder-falcon-hybrid-cover@1" : "q-vitrn/falcon-hybrid-stamp@1",
            page,
            mode,
            authMode: mode,
            purpose,
            falconRoot: cover.falconRoot,
            hybridRoot: cover.hybridRoot,
            secondKind: cover.secondKind,
            messageSha384: cover.messageSha384,
            honesty: "round3-falcon512-and-second-pq-both-verified-not-fips206",
            label: "tested (desk-held ephemeral falcon hybrid; sk not returned)",
          };
          const submit = await new sdk.TopicMessageSubmitTransaction()
            .setTopicId(TOPIC_ID)
            .setMessage(JSON.stringify(note))
            .execute(client);
          const receipt = await submit.getReceipt(client);
          client.close();
          return json({
            ok: true,
            anchored: true,
            mode,
            falconRoot: cover.falconRoot,
            hybridRoot: cover.hybridRoot,
            secondKind: cover.secondKind,
            topicSequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : null,
            topicTx: submit.transactionId.toString(),
            honesty: FALCON_HYBRID_HONESTY,
            detail: "Falcon hybrid stamp anchored. Additive; mldsa65 default unchanged.",
          });
        } catch (err) {
          return json({ ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 400) }, 400);
        }
      },
    },
  },
});
