import { createFileRoute } from "@tanstack/react-router";
import { OPERATOR_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import {
  KEM_PAYLOAD_HONESTY,
  JOB_PAYLOAD_MODES,
  generateMlKem768,
  wrapPayloadMlKem768,
  unwrapPayloadMlKem768,
  kemWrapNote,
  type WrappedPayload,
  ML_KEM_768,
} from "@/lib/qvitrn/kem-payload";
import { fromHex as fx, toHex as tx } from "@/lib/qvitrn/bytes";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function operatorKeyHex(): string {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

export const Route = createFileRoute("/api/kem-payload")({
  server: {
    handlers: {
      GET: async () =>
        json({
          ok: true,
          modes: JOB_PAYLOAD_MODES,
          defaultMode: "plaintext-hash",
          also: ["hqc-wrapped"],
          honesty: KEM_PAYLOAD_HONESTY,
        }),
      POST: async ({ request }) => {
        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return json({ ok: false, detail: "Parse error." }, 400);
        }
        const op = String(body.op ?? "");
        if (op === "keygen") {
          const kp = generateMlKem768();
          return json({
            ok: true,
            mode: "mlkem768-wrapped",
            publicKeyHex: tx(kp.publicKey),
            secretKeyHex: tx(kp.secretKey),
            sizes: ML_KEM_768,
            honesty: "Desk-held test KEM keys only — never reuse in production.",
          });
        }
        if (op === "wrap") {
          const plaintext = String(body.plaintext ?? "");
          const recipientPublicKeyHex = String(body.recipientPublicKeyHex ?? "");
          if (!plaintext || plaintext.length > 50_000) return json({ ok: false, detail: "plaintext required (≤50k)." }, 400);
          try {
            const wrapped = await wrapPayloadMlKem768({
              plaintext,
              recipientPublicKey: fx(recipientPublicKeyHex),
            });
            return json({ ok: true, mode: "mlkem768-wrapped", wrapped, honesty: KEM_PAYLOAD_HONESTY });
          } catch (err) {
            return json({ ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) }, 400);
          }
        }
        if (op === "unwrap") {
          const wrapped = body.wrapped as WrappedPayload;
          const secretKeyHex = String(body.secretKeyHex ?? "");
          const result = await unwrapPayloadMlKem768({
            wrapped,
            recipientSecretKey: fx(secretKeyHex),
          });
          return json(result.ok ? { ok: true, mode: "mlkem768-wrapped", plaintext: result.plaintext } : result, result.ok ? 200 : 400);
        }
        if (op === "anchor") {
          const wrapped = body.wrapped as WrappedPayload;
          if (!wrapped || wrapped.mode !== "mlkem768-wrapped") return json({ ok: false, detail: "Need wrapped payload." }, 400);
          if (!operatorKeyHex()) return json({ ok: false, detail: "Operator key not loaded." }, 400);
          try {
            const sdk = await import("@hiero-ledger/sdk");
            const client = sdk.Client.forTestnet();
            client.setOperator(
              sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
              sdk.PrivateKey.fromStringECDSA(operatorKeyHex()),
            );
            client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
            const note = kemWrapNote(wrapped);
            const submit = await new sdk.TopicMessageSubmitTransaction()
              .setTopicId(TOPIC_ID)
              .setMessage(JSON.stringify(note))
              .execute(client);
            const receipt = await submit.getReceipt(client);
            client.close();
            return json({
              ok: true,
              mode: "mlkem768-wrapped",
              topicSequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : "",
              topicTx: submit.transactionId.toString(),
              plaintextSha384: wrapped.plaintextSha384,
              ciphertextSha384: wrapped.ciphertextSha384,
              honesty: KEM_PAYLOAD_HONESTY,
            });
          } catch (err) {
            return json({ ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) }, 400);
          }
        }
        if (op === "hqc-keygen") {
          try {
            const { hqcKeyPair } = await import("@/lib/qvitrn/hqc-kem");
            const kp = await hqcKeyPair();
            return json({ ok: true, mode: "hqc-wrapped", publicKeyHex: tx(kp.publicKey), privateKeyHex: tx(kp.privateKey) });
          } catch (err) {
            return json({ ok: false, detail: `HQC keygen failed: ${String(err instanceof Error ? err.message : err).slice(0, 180)}. The published hqc package does not ship its wasm in this runtime.` }, 400);
          }
        }
        if (op === "hqc-wrap") {
          const { wrapPayloadHqc } = await import("@/lib/qvitrn/hqc-kem");
          try {
            const wrapped = await wrapPayloadHqc({
              plaintext: String(body.plaintext ?? ""),
              recipientPublicKey: fx(String(body.recipientPublicKeyHex ?? "")),
            });
            return json({ ok: true, mode: "hqc-wrapped", wrapped });
          } catch (err) {
            return json({ ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) }, 400);
          }
        }
        if (op === "hqc-anchor") {
          const { hqcNote } = await import("@/lib/qvitrn/hqc-kem");
          const wrapped = body.wrapped as import("@/lib/qvitrn/hqc-kem").HqcWrapped;
          if (!wrapped || wrapped.mode !== "hqc-wrapped") return json({ ok: false, detail: "Need hqc wrapped" }, 400);
          if (!operatorKeyHex()) return json({ ok: false, detail: "Operator key not loaded." }, 400);
          const sdk = await import("@hiero-ledger/sdk");
          const client = sdk.Client.forTestnet();
          client.setOperator(sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID), sdk.PrivateKey.fromStringECDSA(operatorKeyHex()));
          client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
          const submit = await new sdk.TopicMessageSubmitTransaction().setTopicId(TOPIC_ID).setMessage(JSON.stringify(hqcNote(wrapped))).execute(client);
          const receipt = await submit.getReceipt(client);
          client.close();
          return json({
            ok: true,
            mode: "hqc-wrapped",
            topicSequence: receipt.topicSequenceNumber?.toString() ?? "",
            topicTx: submit.transactionId.toString(),
          });
        }
        return json({ ok: false, detail: "op must be keygen | wrap | unwrap | anchor | hqc-keygen | hqc-wrap | hqc-anchor." }, 400);
      },
    },
  },
});
