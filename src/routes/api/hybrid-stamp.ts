import { createFileRoute } from "@tanstack/react-router";
import { OPERATOR_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import {
  HYBRID_SIGN_HONESTY,
  hybridRootHex,
  verifyHybrid,
  fromHex,
  toHex,
} from "@/lib/qvitrn/hybrid-sign";
import { sha384Text } from "@/lib/qvitrn/hash";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function operatorKeyHex(): string {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

export const Route = createFileRoute("/api/hybrid-stamp")({
  server: {
    handlers: {
      GET: async () =>
        json({
          ok: true,
          modes: ["mldsa65", "hybrid-mldsa65-slh128f"],
          defaultMode: "mldsa65",
          honesty: HYBRID_SIGN_HONESTY,
        }),
      POST: async ({ request }) => {
        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return json({ ok: false, detail: "Parse error." }, 400);
        }
        const mode = String(body.mode ?? "hybrid-mldsa65-slh128f");
        if (mode !== "hybrid-mldsa65-slh128f") {
          return json({ ok: false, detail: "This route anchors hybrid-mldsa65-slh128f only. Use /stamp for mldsa65." }, 400);
        }
        const messageHex = String(body.messageHex ?? "");
        const mldsaPkHex = String(body.mldsaPkHex ?? "");
        const mldsaSigHex = String(body.mldsaSigHex ?? "");
        const slhPkHex = String(body.slhPkHex ?? "");
        const slhSigHex = String(body.slhSigHex ?? "");
        const purpose = String(body.purpose ?? "hybrid-stamp").slice(0, 160);
        try {
          const message = fromHex(messageHex);
          const mldsaPk = fromHex(mldsaPkHex);
          const mldsaSig = fromHex(mldsaSigHex);
          const slhPk = fromHex(slhPkHex);
          const slhSig = fromHex(slhSigHex);
          if (!verifyHybrid({ message, mldsaPk, slhPk, mldsaSig, slhSig })) {
            return json({ ok: false, detail: "Hybrid verify failed (need both ML-DSA-65 and SLH-128f)." }, 400);
          }
          const root = hybridRootHex({ mldsaPk, slhPk, mldsaSig, slhSig });
          if (!operatorKeyHex()) return json({ ok: false, detail: "Operator key not loaded." }, 400);
          const sdk = await import("@hiero-ledger/sdk");
          const client = sdk.Client.forTestnet();
          client.setOperator(
            sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
            sdk.PrivateKey.fromStringECDSA(operatorKeyHex()),
          );
          client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
          const note = {
            v: "q-vitrn/hybrid-stamp@1",
            mode: "hybrid-mldsa65-slh128f",
            purpose,
            messageSha384: sha384Text(Buffer.from(message).toString("utf8")),
            hybridRoot: root,
            mldsaPkSha384: sha384Text(mldsaPkHex),
            slhPkSha384: sha384Text(slhPkHex),
            honesty: "hybrid-mldsa65-and-slh128f-both-verified",
          };
          // message may be binary job bytes — use hex digest instead
          note.messageSha384 = sha384Text(messageHex);
          const submit = await new sdk.TopicMessageSubmitTransaction()
            .setTopicId(TOPIC_ID)
            .setMessage(JSON.stringify(note))
            .execute(client);
          const receipt = await submit.getReceipt(client);
          client.close();
          return json({
            ok: true,
            mode: "hybrid-mldsa65-slh128f",
            hybridRoot: root,
            topicSequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : "",
            topicTx: submit.transactionId.toString(),
            honesty: HYBRID_SIGN_HONESTY,
            detail: "Hybrid stamp anchored (both signatures verified). Additive to mldsa65-only stamps.",
          });
        } catch (err) {
          return json({ ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) }, 400);
        }
      },
    },
  },
});
