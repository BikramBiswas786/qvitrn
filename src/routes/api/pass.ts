import { createFileRoute } from "@tanstack/react-router";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { fromHex, toHex, utf8 } from "@/lib/qvitrn/bytes";
import { claimCalldata, PASS_CLAIM_AMOUNT, PASS_HONESTY, passMessage, SERVICES } from "@/lib/qvitrn/catalog";
import { runServiceChecks } from "@/lib/qvitrn/catalog-check";
import { verifyMlDsa65 } from "@/lib/qvitrn/mldsa";
import { ML_DSA_65, TOKEN_ID } from "@/lib/qvitrn/constants";
import pass from "../../../public/papers/service-pass.json";
import { clientIp, countRecentContractCalls, rateLimit } from "@/lib/qvitrn/rate-limit.server";

/** Desk-side sybil limits. The v1 contract itself cannot enforce these. */
const PASS_LIMITS = { perIpPerDay: 2, desksClaimsPerDay: 15 } as const;
const DAY = 24 * 60 * 60 * 1000;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function alreadyClaimed(contractEvm: string, evm: string): Promise<boolean | null> {
  if (!/^0x[0-9a-fA-F]{40}$/.test(contractEvm) || !/^0x[0-9a-fA-F]{40}$/.test(evm)) return null;
  const data = `0xc884ef83${evm.replace(/^0x/, "").toLowerCase().padStart(64, "0")}`;
  try {
    const res = await fetch("https://testnet.hashio.io/api", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_call",
        params: [{ to: contractEvm, data }, "latest"],
      }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { result?: string };
    if (typeof body.result !== "string" || !body.result.startsWith("0x")) return null;
    return BigInt(body.result) === 1n;
  } catch {
    return null;
  }
}

async function remaining(contractId: string): Promise<number | null> {
  if (!contractId) return null;
  try {
    const res = await fetch(
      `https://testnet.mirrornode.hedera.com/api/v1/accounts/${contractId}/tokens?token.id=${TOKEN_ID}&limit=1`,
    );
    if (!res.ok) return null;
    const body = (await res.json()) as { tokens?: { balance: number }[] };
    const balance = body.tokens?.[0]?.balance;
    return typeof balance === "number" ? Math.floor(balance / PASS_CLAIM_AMOUNT) : 0;
  } catch {
    return null;
  }
}

export const Route = createFileRoute("/api/pass")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const report = pass as {
          deployed?: boolean;
          contractId?: string;
          contractEvm?: string;
          claimAmount?: number;
          token?: string;
          claimsLeftAtDeploy?: number;
          demo?: { accountId?: string; sigHash?: string; status?: string; tx?: string };
          classicalDrain?: { status?: string };
          replay?: { status?: string };
          adminRotate?: string;
          onChainMldsa?: boolean;
          baseLayerPostQuantum?: boolean;
        };
        const claimsLeft = report.contractId ? await remaining(report.contractId) : null;
        const evm = url.searchParams.get("evm") ?? "";
        const claimed =
          report.contractEvm && /^0x[0-9a-fA-F]{40}$/.test(evm)
            ? await alreadyClaimed(report.contractEvm, evm)
            : null;
        const body: Record<string, unknown> = {
          ok: true,
          deprecated: true,
          supersededBy: (pass as { supersededBy?: string }).supersededBy ?? "",
          deprecation: (pass as { deprecation?: string }).deprecation ?? "",
          honesty: PASS_HONESTY,
          services: SERVICES.length,
          deployed: Boolean(report.deployed && report.contractId),
          contractId: report.contractId ?? "",
          contractEvm: report.contractEvm ?? "",
          token: report.token ?? TOKEN_ID,
          claimAmount: report.claimAmount ?? PASS_CLAIM_AMOUNT,
          claimsLeft,
          claimed,
          limits: PASS_LIMITS,
          deskGateOnly: true,
          demo: report.demo ?? null,
          classicalDrain: report.classicalDrain?.status ?? "",
          replay: report.replay?.status ?? "",
          adminRotate: report.adminRotate ?? "",
          onChainMldsa: false,
          baseLayerPostQuantum: false,
        };
        if (url.searchParams.get("check") === "1") body.stress = runServiceChecks();
        return json(body);
      },
      POST: async ({ request }) => {
        // Retired: the contract is empty (every remaining claim was made and forwarded to PQFaucet), so a claim reverts.
        if ((pass as { deprecated?: boolean }).deprecated) {
          return json({ ok: false, deprecated: true, supersededBy: (pass as { supersededBy?: string }).supersededBy ?? "", detail: "ServicePass 0.0.11377253 is deprecated and empty. New wallets get starter funds from PQFaucet on /start (Set up this wallet)." }, 410);
        }
        let input: { accountId?: string; evm?: string; publicKeyHex?: string; signatureHex?: string };
        try {
          input = (await request.json()) as typeof input;
        } catch {
          return json({ ok: false, detail: "Send JSON." }, 400);
        }
        const accountId = String(input.accountId ?? "");
        const evm = String(input.evm ?? "");
        if (!/^0\.0\.[1-9][0-9]{0,9}$/.test(accountId)) {
          return json({ ok: false, detail: "Account id looks like 0.0.123." }, 400);
        }
        if (!/^0x[0-9a-fA-F]{40}$/.test(evm)) return json({ ok: false, detail: "EVM address is required." }, 400);
        const publicKey = fromHex(String(input.publicKeyHex ?? ""));
        const signature = fromHex(String(input.signatureHex ?? ""));
        if (publicKey.length !== ML_DSA_65.publicKeyBytes || signature.length !== ML_DSA_65.signatureBytes) {
          return json({ ok: false, detail: "Need an ML-DSA-65 public key and a 3,309-byte signature." }, 400);
        }
        const message = passMessage(accountId, evm, PASS_CLAIM_AMOUNT);
        if (!verifyMlDsa65(signature, utf8(message), publicKey)) {
          return json({ ok: false, detail: "ML-DSA-65 did not verify. Nothing was prepared." }, 400);
        }
        const report0 = pass as { contractEvm?: string; contractId?: string };
        if (report0.contractEvm) {
          const already = await alreadyClaimed(report0.contractEvm, evm);
          if (already === true) return json({ ok: false, detail: "This address already claimed. A second claim reverts." }, 409);
        }
        if (report0.contractId) {
          const recent = await countRecentContractCalls(report0.contractId);
          if (recent === null) return json({ ok: false, detail: "The mirror did not answer, so the daily cap could not be checked." }, 503);
          if (recent >= PASS_LIMITS.desksClaimsPerDay) {
            return json({ ok: false, detail: `The desk already handed out ${recent} claims in the last 24 hours. The cap is ${PASS_LIMITS.desksClaimsPerDay}.` }, 429);
          }
        }
        const limited = await rateLimit("pass-claim", clientIp(request), PASS_LIMITS.perIpPerDay, DAY);
        if (!limited.ok) return json({ ok: false, detail: limited.detail }, 429);
        const sigHash = toHex(keccak_256(signature));
        const report = pass as { contractEvm?: string; contractId?: string; deployed?: boolean };
        return json({
          ok: true,
          accountId,
          evm: evm.toLowerCase(),
          sigHash,
          message,
          calldata: claimCalldata(sigHash),
          contractEvm: report.contractEvm ?? "",
          contractId: report.contractId ?? "",
          deployed: Boolean(report.deployed && report.contractEvm),
          claimAmount: PASS_CLAIM_AMOUNT,
          onChainMldsa: false,
          detail: report.deployed
            ? "The desk verified the ML-DSA-65 signature here, on the server. The contract will not: it stores only the hash and accepts any non-zero value. Your wallet still has to send the claim."
            : "The lattice signature checks. The claim contract is not recorded yet.",
        });
      },
    },
  },
});
