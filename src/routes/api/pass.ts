import { createFileRoute } from "@tanstack/react-router";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { fromHex, toHex, utf8 } from "@/lib/qvitrn/bytes";
import { claimCalldata, PASS_CLAIM_AMOUNT, PASS_HONESTY, passMessage, SERVICES } from "@/lib/qvitrn/catalog";
import { runServiceChecks } from "@/lib/qvitrn/catalog-check";
import { verifyMlDsa65 } from "@/lib/qvitrn/mldsa";
import { ML_DSA_65, TOKEN_ID } from "@/lib/qvitrn/constants";
import pass from "../../../public/papers/service-pass.json";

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
          honesty: PASS_HONESTY,
          services: SERVICES.length,
          deployed: Boolean(report.deployed && report.contractId),
          contractId: report.contractId ?? "",
          contractEvm: report.contractEvm ?? "",
          token: report.token ?? TOKEN_ID,
          claimAmount: report.claimAmount ?? PASS_CLAIM_AMOUNT,
          claimsLeft,
          claimed,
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
            ? "The lattice signature checks. Your wallet still has to send the claim. The contract stores the hash only."
            : "The lattice signature checks. The claim contract is not recorded yet.",
        });
      },
    },
  },
});
