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
      GET: async () => {
          const { ACCUMULATOR_MODES, AJTAI_ACCUMULATOR_HONESTY } = await import("@/lib/qvitrn/pq-accumulator");
          return json({
            ok: true,
            modes: ACCUMULATOR_MODES.map((m) => m.id),
            defaultMode: "merkle-sha384",
            honesty: ACCUMULATOR_HONESTY,
            ajtaiHonesty: AJTAI_ACCUMULATOR_HONESTY,
          });
        },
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
        if (op === "ajtai-commit") {
          const { AJTAI_ACCUMULATOR_HONESTY } = await import("@/lib/qvitrn/pq-accumulator");
          const rootHex = String(body.rootHex ?? "");
          const seedHex = String(body.seedHex ?? "");
          const n = Number(body.n ?? 0);
          if (!/^[0-9a-f]{64}$/i.test(rootHex) || !Number.isInteger(n) || n < 2) {
            return json({ ok: false, detail: "Need rootHex (32-byte hex) and n>=2 from qvitrn-ajtai-acc CLI." }, 400);
          }
          if (!opKey()) return json({ ok: false, detail: "operator key missing" }, 400);
          const sdk = await import("@hiero-ledger/sdk");
          const client = sdk.Client.forTestnet();
          client.setOperator(sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID), sdk.PrivateKey.fromStringECDSA(opKey()));
          client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
          const note = {
            v: ACCUMULATOR_SCHEMA,
            mode: "ajtai-sis-merkle",
            n,
            rootHex: rootHex.toLowerCase(),
            seedHex: seedHex.toLowerCase() || null,
            verifyOk: body.verifyOk === true,
            honesty: "libQ-ajtai-sis-merkle-DRAFT-RED-param-pending-cleartext-membership-not-zk",
            additiveTo: ["merkle-sha384"],
          };
          const submit = await new sdk.TopicMessageSubmitTransaction().setTopicId(TOPIC_ID).setMessage(JSON.stringify(note)).execute(client);
          const receipt = await submit.getReceipt(client);
          client.close();
          return json({
            ok: true,
            mode: "ajtai-sis-merkle",
            rootHex: note.rootHex,
            n,
            topicSequence: receipt.topicSequenceNumber?.toString() ?? "",
            topicTx: submit.transactionId.toString(),
            honesty: AJTAI_ACCUMULATOR_HONESTY,
          });
        }
        return json({ ok: false, detail: "op commit|prove|verify|ajtai-commit" }, 400);
      },
    },
  },
});
