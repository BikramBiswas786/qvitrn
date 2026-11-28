import { createServerFn } from "@tanstack/react-start";
import { TOKEN_ID } from "@/lib/qvitrn/constants";
import { checkEnvelope } from "@/lib/hub/caps.mjs";

export const getDesk = createServerFn({ method: "GET" }).handler(async () => {
  const { readDeskStatus } = await import("./ledger.server");
  return readDeskStatus();
});

/** Whether the free hub desks can write right now. One mirror read, cached for a minute on the server. */
export const getWriteState = createServerFn({ method: "GET" }).handler(async () => {
  const { readWriteState } = await import("./ledger.server");
  return readWriteState();
});

export const anchorTrace = createServerFn({ method: "POST" })
  .validator((data: { intent: unknown; publicKeyHex: string; signatureHex: string }) => {
    if (!data || typeof data !== "object") throw new Error("Missing envelope.");
    if (typeof data.publicKeyHex !== "string" || typeof data.signatureHex !== "string") {
      throw new Error("Missing lattice material.");
    }
    return data;
  })
  .handler(async ({ data }) => {
    const { submitAnchor } = await import("./ledger.server");
    return submitAnchor(data);
  });

export const anchorJob = createServerFn({ method: "POST" })
  .validator((data: { job: unknown; publicKeyHex: string; signatureHex: string; payerSignatureHex?: string }) => {
    if (!data || typeof data !== "object") throw new Error("Missing envelope.");
    if (typeof data.publicKeyHex !== "string" || typeof data.signatureHex !== "string") {
      throw new Error("Missing lattice material.");
    }
    if (data.payerSignatureHex !== undefined && typeof data.payerSignatureHex !== "string") {
      throw new Error("The payment signature is not a string.");
    }
    const tooBig = checkEnvelope(data);
    if (tooBig) throw new Error(tooBig);
    return data;
  })
  .handler(async ({ data }) => {
    // A hub write counts against the caller's address before any mirror read or chain write.
    const { guardHubWrite } = await import("@/lib/hub/limits.server");
    const blocked = await guardHubWrite(data.job);
    if (blocked) return { status: "rejected" as const, detail: blocked };
    const { submitJob } = await import("./ledger.server");
    return submitJob(data);
  });

export const resolveAccount = createServerFn({ method: "POST" })
  .validator((data: { id: string }) => {
    if (!data || typeof data.id !== "string") throw new Error("Missing account.");
    return { id: data.id.trim() };
  })
  .handler(async ({ data }) => {
    const isAccount = /^0\.0\.[1-9][0-9]{0,9}$/.test(data.id);
    const isEvm = /^0x[0-9a-fA-F]{40}$/.test(data.id);
    if (!isAccount && !isEvm) {
      return { ok: false as const, detail: "Use a testnet id 0.0.123, or the 0x address the wallet shows." };
    }
    try {
      const response = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${data.id}`);
      if (!response.ok) return { ok: false as const, detail: "That account is not on testnet." };
      const body = (await response.json()) as {
        account?: string;
        evm_address?: string;
        balance?: { balance?: number };
        key?: { _type?: string };
      };
      const id = body.account ?? "";
      if (!/^0\.0\.[1-9][0-9]{0,9}$/.test(id)) {
        return { ok: false as const, detail: "The mirror did not return a testnet account id." };
      }
      const tiny = body.balance?.balance;
      const balanceHbar = typeof tiny === "number" ? (tiny / 1e8).toFixed(4) : "0";
      let qvusd = "0";
      try {
        const tokens = await fetch(
          `https://testnet.mirrornode.hedera.com/api/v1/accounts/${id}/tokens?token.id=${TOKEN_ID}&limit=1`,
        );
        if (tokens.ok) {
          const tokenBody = (await tokens.json()) as { tokens?: { balance?: number }[] };
          const balance = tokenBody.tokens?.[0]?.balance;
          if (typeof balance === "number") qvusd = String(balance);
        }
      } catch {
        qvusd = "0";
      }
      const evm = typeof body.evm_address === "string" ? body.evm_address.toLowerCase() : "";
      return { ok: true as const, id, evm, balanceHbar, qvusd, keyType: body.key?._type ?? "" };
    } catch {
      return { ok: false as const, detail: "The mirror node did not answer." };
    }
  });

export const listSeals = createServerFn({ method: "POST" })
  .validator((data: { payee: string }) => {
    if (!data || typeof data.payee !== "string") throw new Error("Missing account.");
    return { payee: data.payee.trim() };
  })
  .handler(async ({ data }) => {
    const { listSeals: read } = await import("./ledger.server");
    return read(data.payee);
  });

export const checkSeal = createServerFn({ method: "POST" })
  .validator((data: { digest: string; sequence: string }) => {
    if (!data || typeof data.digest !== "string") throw new Error("Missing digest.");
    return { digest: data.digest.trim(), sequence: typeof data.sequence === "string" ? data.sequence : "" };
  })
  .handler(async ({ data }) => {
    const { findSeal } = await import("./ledger.server");
    return findSeal(data.digest, data.sequence);
  });

export const checkHubAnchor = createServerFn({ method: "POST" })
  .validator((data: { digest?: string; sequence: string }) => {
    if (!data || typeof data.sequence !== "string") throw new Error("Missing sequence.");
    return { sequence: data.sequence.trim() };
  })
  .handler(async ({ data }) => {
    const { readHubAnchor } = await import("./ledger.server");
    return readHubAnchor(data.sequence);
  });

export const postRollup = createServerFn({ method: "POST" })
  .validator((data: { leaves: string[]; payee: string }) => {
    if (!data || !Array.isArray(data.leaves) || typeof data.payee !== "string") throw new Error("Missing rollup.");
    return { leaves: data.leaves.map((leaf) => leaf.trim()), payee: data.payee.trim() };
  })
  .handler(async ({ data }) => {
    // Best-effort local queue for desk/dev. Vercel functions are read-only except /tmp,
    // so a failed queue write must never block the HCS root post.
    try {
      const { appendLeafQueue } = await import("./leaf-queue");
      const queued = data.leaves.filter((leaf) => /^[0-9a-f]{96}$/.test(leaf));
      if (queued.length > 0) await appendLeafQueue("/tmp/qvitrn-rollup-queue.json", queued);
    } catch {
      // ignore
    }
    const { submitRollup } = await import("./ledger.server");
    return submitRollup(data);
  });

export const checkRollup = createServerFn({ method: "POST" })
  .validator((data: { sequence: string; leaf: string; proof: string[] }) => {
    if (!data || typeof data.sequence !== "string" || typeof data.leaf !== "string" || !Array.isArray(data.proof)) {
      throw new Error("Missing proof.");
    }
    return { sequence: data.sequence.trim(), leaf: data.leaf.trim(), proof: data.proof.map((item) => item.trim()) };
  })
  .handler(async ({ data }) => {
    const { verifyRollup } = await import("./ledger.server");
    return verifyRollup(data);
  });

export const showOmission = createServerFn({ method: "POST" })
  .validator((data: { leaf: string }) => {
    if (!data || typeof data.leaf !== "string") throw new Error("Missing leaf.");
    return { leaf: data.leaf.trim() || "omitted" };
  })
  .handler(async ({ data }) => {
    const { demonstrateOmission } = await import("./ledger.server");
    return demonstrateOmission(data.leaf);
  });
