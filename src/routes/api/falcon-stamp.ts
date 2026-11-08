import { createFileRoute } from "@tanstack/react-router";
import { OPERATOR_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import {
  FALCON_HONESTY,
  FALCON_STAMP_MODES,
  falconLevel,
  falconRootHex,
  falconSizes,
  generateFalcon,
  signFalcon,
  verifyFalcon,
  fromHex,
  toHex,
  type FalconStampMode,
} from "@/lib/qvitrn/falcon";
import { sha384Hex, sha384Text } from "@/lib/qvitrn/hash";
import { utf8 } from "@/lib/qvitrn/bytes";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function operatorKeyHex(): string {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

function isFalconMode(mode: string): mode is FalconStampMode {
  return mode === "falcon-512" || mode === "falcon-1024";
}

export const Route = createFileRoute("/api/falcon-stamp")({
  server: {
    handlers: {
      GET: async () =>
        json({
          ok: true,
          modes: FALCON_STAMP_MODES.map((m) => m.id),
          sizes: {
            "falcon-512": falconSizes("falcon-512"),
            "falcon-1024": falconSizes("falcon-1024"),
          },
          honesty: FALCON_HONESTY,
          note: "Additive to mldsa65 and hybrid-mldsa65-slh128f. Round-3 Falcon-padded, not FIPS 206 FN-DSA.",
        }),
      POST: async ({ request }) => {
        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return json({ ok: false, detail: "Parse error." }, 400);
        }
        const mode = String(body.mode ?? "falcon-512");
        if (!isFalconMode(mode)) {
          return json({ ok: false, detail: "mode must be falcon-512 or falcon-1024." }, 400);
        }
        const action = String(body.action ?? "verify-anchor");
        const purpose = String(body.purpose ?? "falcon-stamp").slice(0, 160);
        const sizes = falconSizes(mode);
        const level = falconLevel(mode);

        try {
          if (action === "desk-stamp") {
            // Ephemeral desk-held key: keygen + sign + verify + HCS anchor. Sk never returned.
            const messageHex = String(body.messageHex ?? "");
            const message = messageHex ? fromHex(messageHex) : utf8(String(body.message ?? `q-vitrn/falcon-desk\n${Date.now()}`));
            const keys = await generateFalcon(mode);
            const signature = await signFalcon(mode, message, keys.secretKey);
            const ok = await verifyFalcon(mode, message, keys.publicKey, signature);
            if (!ok) return json({ ok: false, detail: "Desk Falcon verify failed after sign." }, 500);
            if (!operatorKeyHex()) return json({ ok: false, detail: "Operator key not loaded." }, 400);

            const root = falconRootHex({ publicKey: keys.publicKey, signature });
            const sdk = await import("@hiero-ledger/sdk");
            const client = sdk.Client.forTestnet();
            client.setOperator(
              sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
              sdk.PrivateKey.fromStringECDSA(operatorKeyHex()),
            );
            client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
            const note = {
              v: "q-vitrn/falcon-stamp@1",
              mode,
              level,
              purpose,
              messageSha384: sha384Hex(message),
              falconRoot: root,
              pkSha384: sha384Hex(keys.publicKey),
              sigSha384: sha384Hex(signature),
              pkBytes: sizes.publicKeyBytes,
              sigBytes: sizes.signatureBytes,
              honesty: "round3-falcon-padded-not-fips206-fn-dsa",
              label: "tested (desk-held ephemeral key; sk not returned)",
            };
            const submit = await new sdk.TopicMessageSubmitTransaction()
              .setTopicId(TOPIC_ID)
              .setMessage(JSON.stringify(note))
              .execute(client);
            const receipt = await submit.getReceipt(client);
            client.close();
            return json({
              ok: true,
              mode,
              level,
              falconRoot: root,
              publicKeyHex: toHex(keys.publicKey),
              signatureHex: toHex(signature),
              messageSha384: note.messageSha384,
              topicSequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : "",
              topicTx: submit.transactionId.toString(),
              sizes,
              honesty: FALCON_HONESTY,
              detail: "Falcon desk stamp anchored. Additive mode; mldsa65 default unchanged.",
            });
          }

          // verify-anchor: client-supplied pk/sig
          const messageHex = String(body.messageHex ?? "");
          const publicKeyHex = String(body.publicKeyHex ?? "");
          const signatureHex = String(body.signatureHex ?? "");
          const message = fromHex(messageHex);
          const publicKey = fromHex(publicKeyHex);
          const signature = fromHex(signatureHex);
          if (!(await verifyFalcon(mode, message, publicKey, signature))) {
            return json({ ok: false, detail: `Falcon-${level} verify failed.` }, 400);
          }
          if (!operatorKeyHex()) return json({ ok: false, detail: "Operator key not loaded." }, 400);
          const root = falconRootHex({ publicKey, signature });
          const sdk = await import("@hiero-ledger/sdk");
          const client = sdk.Client.forTestnet();
          client.setOperator(
            sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
            sdk.PrivateKey.fromStringECDSA(operatorKeyHex()),
          );
          client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
          const note = {
            v: "q-vitrn/falcon-stamp@1",
            mode,
            level,
            purpose,
            messageSha384: sha384Text(messageHex),
            falconRoot: root,
            pkSha384: sha384Text(publicKeyHex),
            sigSha384: sha384Text(signatureHex),
            pkBytes: sizes.publicKeyBytes,
            sigBytes: sizes.signatureBytes,
            honesty: "round3-falcon-padded-not-fips206-fn-dsa",
          };
          const submit = await new sdk.TopicMessageSubmitTransaction()
            .setTopicId(TOPIC_ID)
            .setMessage(JSON.stringify(note))
            .execute(client);
          const receipt = await submit.getReceipt(client);
          client.close();
          return json({
            ok: true,
            mode,
            level,
            falconRoot: root,
            topicSequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : "",
            topicTx: submit.transactionId.toString(),
            honesty: FALCON_HONESTY,
            detail: "Falcon stamp verified server-side and anchored.",
          });
        } catch (err) {
          return json({ ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 400) }, 400);
        }
      },
    },
  },
});
