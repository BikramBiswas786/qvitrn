import { createFileRoute } from "@tanstack/react-router";
import catalog from "@/lib/midnight/dataset-catalog.json";

export const config = { maxDuration: 300 };

type Item = {
  object_id: string;
  owner: string;
  title?: string;
  kind?: string;
  supply?: number;
  bytes?: number;
  commitment?: string;
  pq_alg?: string;
  manifest_tx?: string;
  manifest_url?: string;
  manifest_address?: string;
  price_tnight?: number | null;
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export const Route = createFileRoute("/api/midnight/data-nft")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("op") === "txs") {
          const { readRecentTxsServer } = await import("@/lib/midnight/recent-txs.server.mjs");
          const listed = await readRecentTxsServer(url.searchParams.get("address") || "");
          return json(listed);
        }
        const shipped = catalog as Item[];
        let items: Item[] = shipped;
        try {
          const { getSql } = await import("@/lib/db");
          const sql = await getSql();
          const rows = await sql<Item>`
            select object_id, owner, title, kind, supply, bytes, commitment, pq_alg,
                   manifest_tx, manifest_url, manifest_address, price_tnight, created_at
            from midnight_data_nft
            order by created_at desc
            limit 40
          `;
          const seen = new Set(rows.map((row) => row.object_id));
          items = [...rows, ...shipped.filter((row) => !seen.has(row.object_id))];
        } catch {
          items = shipped;
        }
        const issued = new Map(shipped.map((row) => [row.object_id, row]));
        items = items.map((item) => {
          const authority = issued.get(item.object_id);
          if (!authority) return item;
          return {
            ...item,
            owner: authority.owner,
            title: item.title || authority.title,
            price_tnight: item.price_tnight ?? authority.price_tnight,
          };
        });
        try {
          const { annotateCatalog } = await import("@/lib/midnight/dataset-possession.server");
          const annotated = await annotateCatalog(items);
          return json({
            ok: true,
            revision: "desk-set-5",
            escrow_pk: annotated.escrow_pk,
            agent_view: "titles, issuer, price, and hashes — not the reading",
            items: annotated.items,
          });
        } catch {
          return json({ ok: true, revision: "desk-set-5", items });
        }
      },
      POST: async ({ request }) => {
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!body) return json({ ok: false, detail: "The mint body could not be read. Nothing was submitted." }, 400);
        const op = body.op === "transfer" ? "transfer" : body.op === "list" ? "list" : body.op === "anchor" ? "anchor" : body.op === "possess" ? "possess" : body.op === "open" ? "open" : body.op === "relist" ? "relist" : body.op === "bind" ? "bind" : body.op === "hold" ? "hold" : body.op === "release" ? "release" : body.op === "accept" ? "accept" : body.op === "dispute" ? "dispute" : body.op === "offer" ? "offer" : "mint";
        if (op === "hold" || op === "possess" || op === "open" || op === "relist" || op === "bind" || op === "release" || op === "accept" || op === "dispute" || op === "offer") {
          const { possessDataset, openDataset, relistDataset, bindHolder, registerHeld, releaseDataset, acceptDataset, disputeDataset, offerDataset } = await import("@/lib/midnight/dataset-possession.server");
          const shipped = catalog as Item[];
          const result = op === "hold" ? await registerHeld(shipped, body) : op === "possess" ? await possessDataset(shipped, body) : op === "open" ? await openDataset(shipped, body) : op === "bind" ? await bindHolder(shipped, body) : op === "release" ? await releaseDataset(shipped, body) : op === "accept" ? await acceptDataset(shipped, body) : op === "dispute" ? await disputeDataset(shipped, body) : op === "offer" ? await offerDataset(shipped, body) : await relistDataset(shipped, body);
          return json(result, result.status);
        }
        if (op === "transfer") return transfer(body);
        if (op === "list") return listForSale(body);
        if (op === "anchor") return anchorCells(body);
        try {
          return await mint();
        } catch (error) {
          const message = error instanceof Error ? `${error.name}: ${error.message}` : "Mint threw before a receipt.";
          return json({ ok: false, detail: message.slice(0, 400) }, 502);
        }
      },
    },
  },
});

async function mint() {
  return json(
    {
      ok: false,
      cells: [],
      detail: "Desk mint is off. Reload https://qvitrn-mu.vercel.app/midnight/data-nft. The button must say Seal and pay 1 tNIGHT. Lace or 1AM pays that. The fee cursor is not used. Nothing was submitted.",
    },
    409,
  );
}

async function anchorCells(body: Record<string, unknown>) {
  const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
  const owner = typeof body.owner === "string" ? body.owner.trim() : "";
  const payload = typeof body.payload === "string" ? body.payload : "";
  if (!/^[0-9a-f]{32}$/.test(objectId) || !owner.startsWith("mn_addr_preview")) {
    return json({ ok: false, detail: "Anchor needs the object id and the owner Preview address. Nothing was submitted." }, 400);
  }
  if (payload.length < 3 || payload.length > 200_000) {
    return json({ ok: false, detail: "The ciphertext payload is missing or too large. Nothing was submitted." }, 400);
  }
  if (/kemSk|dsaSk|opening-key|passphrase|shared/i.test(payload)) {
    return json({ ok: false, detail: "The payload contains a key or passphrase. The server refuses it. Nothing was submitted." }, 400);
  }
  const { previewDeployDataCell } = await import("@/lib/midnight/preview-transfer.server");
  const chunks: string[] = [];
  const size = 20000;
  for (let i = 0; i < payload.length; i += size) {
    chunks.push(JSON.stringify({
      schema: "qv-data-nft-file@1",
      objectId,
      index: Math.floor(i / size),
      count: Math.ceil(payload.length / size),
      total: payload.length,
      data: payload.slice(i, i + size),
    }));
  }
  const hashes: string[] = [];
  for (const chunk of chunks) {
    const deployed = await previewDeployDataCell(chunk);
    if (!deployed.ok || !deployed.hash) return json({ ok: false, detail: deployed.detail || "Midnight refused a ciphertext cell." }, 502);
    hashes.push(deployed.hash);
  }
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await sql`update midnight_data_nft set cells = ${JSON.stringify(hashes)} where object_id = ${objectId} and owner = ${owner}`;
  } catch {
    /* the cells are on-chain even if the index is quiet */
  }
  return json({
    ok: true,
    objectId,
    cells: hashes,
    detail: `Posted ${hashes.length} post-quantum ciphertext cell${hashes.length === 1 ? "" : "s"} on Midnight Preview. Node operators see only the encrypted wrap. The opening key never left this device.`,
  });
}

async function listForSale(body: Record<string, unknown>) {
  const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
  const from = typeof body.from === "string" ? body.from.trim() : "";
  const price = Number(body.price);
  if (!/^[0-9a-f]{32}$/.test(objectId) || !from.startsWith("mn_addr_preview")) {
    return json({ ok: false, detail: "A listing needs the object id and the owner Preview address. Nothing was submitted." }, 400);
  }
  if (price !== 1 && price !== 2 && price !== 3) {
    return json({ ok: false, detail: "The ask is 1, 2, or 3 tNIGHT. Nothing was submitted." }, 400);
  }
  const shipped = (catalog as Item[]).find((row) => row.object_id === objectId);
  let current = "";
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const rows = await sql<{ owner: string }>`select owner from midnight_data_nft where object_id = ${objectId}`;
    current = rows[0]?.owner ?? "";
  } catch {
    current = "";
  }
  if (!current && shipped) current = shipped.owner;
  if (!current) return json({ ok: false, detail: "That mint is not in the index. Nothing was submitted." }, 404);
  if (current !== from) return json({ ok: false, detail: "Only the recorded owner can list it. Nothing was submitted." }, 403);
  const { previewDeployDataCell } = await import("@/lib/midnight/preview-transfer.server");
  const payload = JSON.stringify({ schema: "qv-data-nft-list@1", objectId, seller: from, price });
  const deployed = await previewDeployDataCell(payload);
  if (!deployed.ok || !deployed.hash) return json({ ok: false, detail: deployed.detail || "Midnight refused the listing." }, 502);
  const url = `https://www.midnightexplorer.com/preview/tx/${deployed.hash}`;
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await sql`update midnight_data_nft set price_tnight = ${price} where object_id = ${objectId} and owner = ${from}`;
  } catch {
    /* the listing cell is the receipt */
  }
  return json({
    ok: true,
    objectId,
    price,
    tx: deployed.hash,
    url,
    detail: `Listed for ${price} tNIGHT. The ciphertext stays encrypted. The key file is not for sale by itself.`,
  });
}

async function transfer(body: Record<string, unknown>) {
  const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
  const from = typeof body.from === "string" ? body.from.trim() : "";
  const to = typeof body.to === "string" ? body.to.trim() : "";
  const payTx = typeof body.payTx === "string" && /^[0-9a-f]{32,128}$/i.test(body.payTx.replace(/^0x/i, "")) ? body.payTx.replace(/^0x/i, "") : "";
  const price = Number(body.price);
  const ask = price === 1 || price === 2 || price === 3 ? price : 0;
  if (!/^[0-9a-f]{32}$/.test(objectId) || !from.startsWith("mn_addr_preview") || !to.startsWith("mn_addr_preview")) {
    return json({ ok: false, detail: "Transfer needs the object id and two Preview addresses. Nothing was submitted." }, 400);
  }
  let current = "";
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const rows = await sql<{ owner: string }>`select owner from midnight_data_nft where object_id = ${objectId}`;
    current = rows[0]?.owner ?? "";
    if (current && current !== from) {
      return json({ ok: false, detail: "That address is not the recorded owner. Nothing was submitted." }, 403);
    }
  } catch {
    current = "";
  }
  const { previewDeployDataCell } = await import("@/lib/midnight/preview-transfer.server");
  const payload = JSON.stringify({ schema: "qv-data-nft-transfer@1", objectId, from, to, price: ask || undefined, payTx: payTx || undefined });
  const deployed = await previewDeployDataCell(payload);
  if (!deployed.ok || !deployed.hash) return json({ ok: false, detail: deployed.detail || "Midnight refused the transfer." }, 502);
  const url = `https://www.midnightexplorer.com/preview/tx/${deployed.hash}`;
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await sql`update midnight_data_nft set owner = ${to}, price_tnight = null where object_id = ${objectId}`;
  } catch {
    /* chain cell still names the new owner */
  }
  return json({
    ok: true,
    objectId,
    from,
    to,
    tx: deployed.hash,
    url,
    detail: "A transfer cell names the new owner. The ciphertext did not move. The seller must hand the key file to the buyer. The chain does not hide the ciphertext.",
  });
}
