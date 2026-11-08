import { createFileRoute } from "@tanstack/react-router";
import { OPERATOR_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import {
  AUDIT_STAMP_HONESTY,
  HEALTH_AUDIT_SCHEMA,
  FINANCE_AUDIT_SCHEMA,
  healthCanonical,
  financeCanonical,
  hashSubject,
  type HealthAuditRecord,
  type FinanceAuditRecord,
} from "@/lib/qvitrn/audit-stamp";
import { sha384Text } from "@/lib/qvitrn/hash";
import { verifyMlDsa65 } from "@/lib/qvitrn/mldsa";
import { fromHex, utf8 } from "@/lib/qvitrn/bytes";
import { ML_DSA_65 } from "@/lib/qvitrn/constants";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
function opKey() {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

export const Route = createFileRoute("/api/audit-stamp")({
  server: {
    handlers: {
      GET: async () => json({ ok: true, honesty: AUDIT_STAMP_HONESTY, modes: ["document", "health-audit", "finance-audit"] }),
      POST: async ({ request }) => {
        let body: Record<string, unknown>;
        try { body = (await request.json()) as Record<string, unknown>; } catch { return json({ ok: false, detail: "parse" }, 400); }
        const mode = String(body.mode ?? "");
        const pkHex = String(body.pkHex ?? "");
        const signatureHex = String(body.signatureHex ?? "");
        if (!opKey()) return json({ ok: false, detail: "operator key missing" }, 400);
        let canonical = "";
        let note: Record<string, unknown> = {};
        if (mode === "health-audit") {
          const rec: HealthAuditRecord = {
            v: HEALTH_AUDIT_SCHEMA,
            mode: "health-audit",
            subjectIdHash: String(body.subjectIdHash ?? hashSubject(String(body.subjectRaw ?? "anon"))),
            encounterIdHash: String(body.encounterIdHash ?? sha384Text(String(body.encounterRaw ?? "enc"))),
            recordType: (body.recordType as HealthAuditRecord["recordType"]) ?? "encounter",
            payloadSha384: String(body.payloadSha384 ?? ""),
            jurisdiction: String(body.jurisdiction ?? "US-demo"),
            nonce: String(body.nonce ?? "ha1"),
          };
          if (!/^[0-9a-f]{96}$/.test(rec.payloadSha384)) return json({ ok: false, detail: "payloadSha384 required" }, 400);
          canonical = healthCanonical(rec);
          note = { ...rec, honesty: "health-audit-digest-only-no-phi" };
        } else if (mode === "finance-audit") {
          const rec: FinanceAuditRecord = {
            v: FINANCE_AUDIT_SCHEMA,
            mode: "finance-audit",
            accountIdHash: String(body.accountIdHash ?? hashSubject(String(body.accountRaw ?? "acct"))),
            instrument: (body.instrument as FinanceAuditRecord["instrument"]) ?? "transfer",
            amountBucket: String(body.amountBucket ?? "1-10"),
            payloadSha384: String(body.payloadSha384 ?? ""),
            jurisdiction: String(body.jurisdiction ?? "US-demo"),
            nonce: String(body.nonce ?? "fa1"),
          };
          if (!/^[0-9a-f]{96}$/.test(rec.payloadSha384)) return json({ ok: false, detail: "payloadSha384 required" }, 400);
          canonical = financeCanonical(rec);
          note = { ...rec, honesty: "finance-audit-digest-only-no-pii" };
        } else {
          return json({ ok: false, detail: "mode must be health-audit | finance-audit" }, 400);
        }
        const msg = utf8(canonical);
        const pk = fromHex(pkHex.replace(/^0x/, "").toLowerCase());
        const sig = fromHex(signatureHex.replace(/^0x/, "").toLowerCase());
        if (pk.length !== ML_DSA_65.publicKeyBytes || sig.length !== ML_DSA_65.signatureBytes) {
          return json({ ok: false, detail: "ML-DSA-65 pk/sig required" }, 400);
        }
        if (!verifyMlDsa65(sig, msg, pk)) return json({ ok: false, detail: "ML-DSA-65 verify failed" }, 400);
        const sdk = await import("@hiero-ledger/sdk");
        const client = sdk.Client.forTestnet();
        client.setOperator(sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID), sdk.PrivateKey.fromStringECDSA(opKey()));
        client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
        const submit = await new sdk.TopicMessageSubmitTransaction().setTopicId(TOPIC_ID).setMessage(JSON.stringify(note)).execute(client);
        const receipt = await submit.getReceipt(client);
        client.close();
        return json({
          ok: true,
          mode,
          topicSequence: receipt.topicSequenceNumber?.toString() ?? "",
          topicTx: submit.transactionId.toString(),
          honesty: AUDIT_STAMP_HONESTY,
        });
      },
    },
  },
});
