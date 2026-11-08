import { createFileRoute } from "@tanstack/react-router";
import { OPERATOR_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import {
  ACCUMULATOR_HONESTY,
  ACCUMULATOR_SCHEMA,
  foldMerkle384,
  leafOf,
  proveInclusion,
  verifyInclusion,
} from "@/lib/qvitrn/pq-accumulator";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
function opKey() {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

export const Route = createFileRoute("/api/pq-accumulator")({
  server: {
    handlers: {
      GET: async () => json({ ok: true, mode: "merkle-sha384", honesty: ACCUMULATOR_HONESTY }),
      POST: async ({ request }) => {
        let body: Record<string, unknown>;
        try { body = (await request.json()) as Record<string, unknown>; } catch { return json({ ok: false, detail: "parse" }, 400); }
        const op = String(body.op ?? "");
        const members = (body.members as string[]) ?? [];
        if (op === "commit" || op === "prove") {
          if (!Array.isArray(members) || members.length < 1) return json({ ok: false, detail: "members[] required" }, 400);
          const leaves = members.map(leafOf);
          const rootHex = foldMerkle384(leaves);
          if (op === "commit") {
            if (!opKey()) return json({ ok: false, detail: "operator key missing" }, 400);
            const sdk = await import("@hiero-ledger/sdk");
            const client = sdk.Client.forTestnet();
            client.setOperator(sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID), sdk.PrivateKey.fromStringECDSA(opKey()));
            client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
            const note = {
              v: ACCUMULATOR_SCHEMA,
              mode: "merkle-sha384",
              n: leaves.length,
              rootHex,
              honesty: "pq-accumulator-merkle-sha384-prototype",
            };
            const submit = await new sdk.TopicMessageSubmitTransaction().setTopicId(TOPIC_ID).setMessage(JSON.stringify(note)).execute(client);
            const receipt = await submit.getReceipt(client);
            client.close();
            return json({
              ok: true,
              mode: "merkle-sha384",
              rootHex,
              n: leaves.length,
              topicSequence: receipt.topicSequenceNumber?.toString() ?? "",
              topicTx: submit.transactionId.toString(),
              honesty: ACCUMULATOR_HONESTY,
            });
          }
          const index = Number(body.index ?? 0);
          const proof = proveInclusion(leaves, index);
          return json({ ok: true, proof, verified: verifyInclusion(proof), honesty: ACCUMULATOR_HONESTY });
        }
        if (op === "verify") {
          const proof = body.proof as Parameters<typeof verifyInclusion>[0];
          return json({ ok: true, verified: verifyInclusion(proof), honesty: ACCUMULATOR_HONESTY });
        }
        return json({ ok: false, detail: "op commit|prove|verify" }, 400);
      },
    },
  },
});
