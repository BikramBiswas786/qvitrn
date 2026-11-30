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

async function readySeal(sql: { unsafe?: unknown } & ((strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>)) {
  await sql`alter table midnight_dataset_seal add column if not exists holder text`;
  await sql`alter table midnight_dataset_seal add column if not exists pay_tx text`;
  await sql`alter table midnight_dataset_seal add column if not exists buyer_wallet text`;
  await sql`alter table midnight_dataset_seal add column if not exists buyer_desk text`;
  await sql`alter table midnight_dataset_seal add column if not exists buyer_dsa text`;
  await sql`alter table midnight_dataset_seal add column if not exists offer_wrap text`;
  await sql`alter table midnight_dataset_seal add column if not exists pq_wrap text`;
  await sql`alter table midnight_data_nft add column if not exists price_tnight integer`;
}

async function deployCells(objectId: string, payload: string) {
  if (payload.length < 3) return [] as string[];
  if (/kemSk|dsaSk|opening-key|passphrase|"shared"/i.test(payload)) {
    throw new Error("The payload contains a key or passphrase. The server refuses it. Nothing was submitted.");
  }
  const { previewDeployDataCell } = await import("@/lib/midnight/preview-transfer.server");
  const size = 20000;
  const count = Math.ceil(payload.length / size);
  const hashes: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const chunk = JSON.stringify({
      schema: "qv-pq-nft@1",
      alg: "ML-KEM-768+AES-256-GCM+ML-DSA-65+SLH-DSA-SHA2-128f",
      objectId,
      index,
      count,
      total: payload.length,
      data: payload.slice(index * size, index * size + size),
    });
    const deployed = await previewDeployDataCell(chunk);
    if (!deployed.ok || !deployed.hash) throw new Error(deployed.detail || "Midnight refused a ciphertext cell.");
    hashes.push(deployed.hash);
  }
  return hashes;
}

async function listForSale(body: Record<string, unknown>) {
  const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
  const from = typeof body.from === "string" ? body.from.trim() : "";
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 160) : "Dataset NFT";
  const commitment = typeof body.commitment === "string" && /^[0-9a-f]{96}$/.test(body.commitment) ? body.commitment : "0".repeat(96);
  const payload = typeof body.payload === "string" ? body.payload : "";
  const price = Number(body.price);
  if (!/^[0-9a-f]{32}$/.test(objectId) || !from.startsWith("mn_addr_preview")) {
    return json({ ok: false, detail: "A listing needs the object id and the owner Preview address. Nothing was submitted." }, 400);
  }
  if (price !== 1 && price !== 2 && price !== 3) {
    return json({ ok: false, detail: "The ask is 1, 2, or 3 tNIGHT. Nothing was submitted." }, 400);
  }
  const shipped = (catalog as Item[]).find((row) => row.object_id === objectId);
  if (shipped && shipped.owner !== from) {
    return json({ ok: false, detail: "Only the recorded owner can list it. Nothing was submitted." }, 403);
  }
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await readySeal(sql as never);
    const nft = await sql<{ owner: string }>`select owner from midnight_data_nft where object_id = ${objectId}`;
    const seal = await sql<{ holder: string | null; issuer: string }>`select holder, issuer from midnight_dataset_seal where object_id = ${objectId}`;
    const recorded = nft[0]?.owner || seal[0]?.holder || seal[0]?.issuer || "";
    if (recorded && recorded !== from) {
      return json({ ok: false, detail: "Only the recorded owner can list it. Nothing was submitted." }, 403);
    }
    await sql`
      insert into midnight_data_nft
        (object_id, owner, title, kind, supply, bytes, commitment, pq_alg, manifest_tx, manifest_url, manifest_address, cells, price_tnight)
      values
        (${objectId}, ${from}, ${title}, ${"NFT"}, ${1}, ${0}, ${commitment}, ${"ML-KEM-768+AES-256-GCM+ML-DSA-65+SLH-DSA-SHA2-128f"}, ${""}, ${""}, ${""}, ${"[]"}, ${price})
      on conflict (object_id) do update set owner = ${from}, title = ${title}, price_tnight = ${price}
    `;
    if (seal[0]) {
      await sql`update midnight_dataset_seal set holder = ${from}, issuer = coalesce(issuer, ${from}), price_tnight = ${price}, updated_at = now() where object_id = ${objectId}`;
    } else {
      await sql`
        insert into midnight_dataset_seal
          (object_id, issuer, possessor, price_tnight, generation, kem_ciphertext, aes_nonce, aes_ciphertext, plaintext_sha384, holder)
        values
          (${objectId}, ${from}, ${from}, ${price}, ${1}, ${""}, ${""}, ${""}, ${commitment}, ${from})
        on conflict (object_id) do update set holder = ${from}, price_tnight = ${price}, updated_at = now()
      `;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 240) : "The index did not accept the listing.";
    return json({ ok: false, detail: `${message} Nothing was submitted.` }, 502);
  }
  const { rememberMarket } = await import("@/lib/midnight/dataset-possession.server");
  rememberMarket(objectId, { holder: from, issuer: from, price });
  if (body.anchor !== "server-cell") {
    return json({
      ok: true,
      objectId,
      price,
      listed: true,
      detail: `Listed for ${price} tNIGHT. No server cell was posted, so this request does not wait on the desk wallet. The file and the phrase stayed in the browser. A public or shielded color, once the Compact contract is deployed, is what Lace can list.`,
    });
  }
  let hashes: string[] = [];
  let chainDetail = "";
  try {
    const listing = JSON.stringify({ schema: "qv-pq-nft-list@1", objectId, seller: from, price, alg: "ML-KEM-768+AES-256-GCM+ML-DSA-65+SLH-DSA-SHA2-128f" });
    hashes = await deployCells(objectId, payload ? `${listing}\n${payload}` : listing);
    chainDetail = `Listed for ${price} tNIGHT. ${hashes.length} Preview cell${hashes.length === 1 ? "" : "s"} hold the post-quantum ciphertext. Lace shows the tNIGHT receipt in activity, not a picture gallery.`;
    try {
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      const url = `https://www.midnightexplorer.com/preview/tx/${hashes[0]}`;
      await sql`update midnight_data_nft set manifest_tx = ${hashes[0]}, manifest_url = ${url}, cells = ${JSON.stringify(hashes)} where object_id = ${objectId}`;
    } catch {
      /* the cells are on Preview even if the index link is quiet */
    }
  } catch (error) {
    chainDetail = error instanceof Error ? error.message.slice(0, 300) : "Midnight did not accept the cell.";
    return json({
      ok: true,
      objectId,
      price,
      listed: true,
      detail: `Listed for ${price} tNIGHT in this market. The Preview cell did not land: ${chainDetail}`,
    });
  }
  return json({
    ok: true,
    objectId,
    price,
    tx: hashes[0],
    url: `https://www.midnightexplorer.com/preview/tx/${hashes[0]}`,
    cells: hashes,
    detail: chainDetail,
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
    await readySeal(sql as never);
    const rows = await sql<{ owner: string }>`select owner from midnight_data_nft where object_id = ${objectId}`;
    const seal = await sql<{ holder: string | null }>`select holder from midnight_dataset_seal where object_id = ${objectId}`;
    current = seal[0]?.holder || rows[0]?.owner || "";
    if (current && current !== from) {
      return json({ ok: false, detail: "That address is not the recorded owner. Nothing was submitted." }, 403);
    }
    await sql`
      insert into midnight_data_nft
        (object_id, owner, title, kind, supply, bytes, commitment, pq_alg, manifest_tx, manifest_url, manifest_address, cells, price_tnight)
      values
        (${objectId}, ${to}, ${"Dataset NFT"}, ${"NFT"}, ${1}, ${0}, ${"0".repeat(96)}, ${"ML-KEM-768+AES-256-GCM+ML-DSA-65+SLH-DSA-SHA2-128f"}, ${payTx}, ${payTx ? `https://www.midnightexplorer.com/preview/tx/${payTx}` : ""}, ${""}, ${"[]"}, ${null})
      on conflict (object_id) do update set owner = ${to}, price_tnight = null
    `;
    if (seal[0]) {
      await sql`update midnight_dataset_seal set holder = ${to}, price_tnight = null, pay_tx = ${payTx || null}, buyer_wallet = null, buyer_desk = null, updated_at = now() where object_id = ${objectId}`;
    } else {
      await sql`
        insert into midnight_dataset_seal
          (object_id, issuer, possessor, price_tnight, generation, kem_ciphertext, aes_nonce, aes_ciphertext, plaintext_sha384, holder, pay_tx)
        values
          (${objectId}, ${from}, ${to}, ${null}, ${1}, ${""}, ${""}, ${""}, ${"0".repeat(96)}, ${to}, ${payTx || null})
        on conflict (object_id) do update set holder = ${to}, price_tnight = null, pay_tx = ${payTx || null}
      `;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 200) : "The owner index did not move.";
    return json({ ok: false, detail: message }, 502);
  }
  const { rememberMarket } = await import("@/lib/midnight/dataset-possession.server");
  rememberMarket(objectId, { holder: to, price: null, payTx: payTx || null });
  if (body.anchor !== "server-cell") {
    return json({
      ok: true,
      objectId,
      from,
      to,
      detail: `Ownership index moved to ${to}. Receipt ${payTx || "not attached"}. No server cell was posted. The ciphertext did not move. The seller seals a new copy to the buyer in the browser. The old phrase stops opening that new copy.`,
    });
  }
  const { previewDeployDataCell } = await import("@/lib/midnight/preview-transfer.server");
  const payload = JSON.stringify({ schema: "qv-data-nft-transfer@1", objectId, from, to, price: ask || undefined, payTx: payTx || undefined });
  const deployed = await previewDeployDataCell(payload);
  if (!deployed.ok || !deployed.hash) {
    return json({
      ok: true,
      objectId,
      from,
      to,
      detail: `Ownership moved to ${to}. The Preview transfer cell did not land: ${deployed.detail || "Midnight refused the cell."} Open Portfolio on the buyer wallet.`,
    });
  }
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
