import { createFileRoute } from "@tanstack/react-router";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { sha384 } from "@noble/hashes/sha2.js";
import catalog from "@/lib/midnight/dataset-catalog.json";

export const config = { maxDuration: 300 };

const CELL_RAW = 20000;
const MAX_CELLS = 8;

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

function hexToBytes(hex: string) {
  const clean = hex.replace(/^0x/, "").trim();
  if (!/^[0-9a-f]+$/i.test(clean) || clean.length % 2 !== 0) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function b64ToBytes(value: string) {
  try {
    const raw = atob(value);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export const Route = createFileRoute("/api/midnight/data-nft")({
  server: {
    handlers: {
      GET: async () => {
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
        const op = body.op === "transfer" ? "transfer" : body.op === "list" ? "list" : body.op === "possess" ? "possess" : body.op === "open" ? "open" : body.op === "relist" ? "relist" : body.op === "bind" ? "bind" : body.op === "hold" ? "hold" : "mint";
        if (op === "hold" || op === "possess" || op === "open" || op === "relist" || op === "bind") {
          const { possessDataset, openDataset, relistDataset, bindHolder, registerHeld } = await import("@/lib/midnight/dataset-possession.server");
          const shipped = catalog as Item[];
          const result = op === "hold" ? await registerHeld(shipped, body) : op === "possess" ? await possessDataset(shipped, body) : op === "open" ? await openDataset(shipped, body) : op === "bind" ? await bindHolder(shipped, body) : await relistDataset(shipped, body);
          return json(result, result.status);
        }
        if (op === "transfer") return transfer(body);
        if (op === "list") return listForSale(body);
        try {
          return await mint(body);
        } catch (error) {
          const message = error instanceof Error ? `${error.name}: ${error.message}` : "Mint threw before a receipt.";
          return json({ ok: false, detail: message.slice(0, 400) }, 502);
        }
      },
    },
  },
});

async function mint(body: Record<string, unknown>) {
  if (body.probe === "enter") return json({ ok: true, detail: "mint entered" });
  const owner = typeof body.owner === "string" ? body.owner.trim() : "";
  const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 80) : "Dataset NFT";
  const kind = body.kind === "SFT" ? "SFT" : "NFT";
  const supply = kind === "SFT" ? Math.min(1_000_000, Math.max(2, Number(body.supply) || 2)) : 1;
  const commitment = typeof body.commitment === "string" ? body.commitment.trim() : "";
  const pkHex = typeof body.pk === "string" ? body.pk.trim() : "";
  const sigHex = typeof body.sig === "string" ? body.sig.trim() : "";
  const chunks = Array.isArray(body.chunks) ? body.chunks.filter((item): item is string => typeof item === "string") : [];
  if (!owner.startsWith("mn_addr_preview")) {
    return json({ ok: false, detail: "Connect a Midnight Preview wallet first. The owner must be that unshielded address. Nothing was submitted." }, 400);
  }
  if (!/^[0-9a-f]{32}$/.test(objectId)) return json({ ok: false, detail: "Object id is not valid. Nothing was submitted." }, 400);
  if (!/^[0-9a-f]{96}$/.test(commitment)) return json({ ok: false, detail: "Commitment is not a SHA-384 hex. Nothing was submitted." }, 400);
  if (chunks.length < 1 || chunks.length > MAX_CELLS) {
    return json({ ok: false, detail: `This desk writes 1 to ${MAX_CELLS} ciphertext cells. A larger file is refused. Nothing was submitted.` }, 400);
  }
  const raws = chunks.map(b64ToBytes);
  if (raws.some((item) => !item || item.length < 1 || item.length > CELL_RAW)) {
    return json({ ok: false, detail: "A ciphertext cell is missing or too large. Nothing was submitted." }, 400);
  }
  const total = raws.reduce((sum, item) => sum + (item?.length ?? 0), 0);
  const canonical = `qv-data-nft@1\n${objectId}\n${owner}\n${commitment}\n${total}\n${kind}\n${supply}`;
  const pk = hexToBytes(pkHex);
  const sig = hexToBytes(sigHex);
  if (!pk || !sig || ml_dsa65.verify(sig, new TextEncoder().encode(canonical), pk) !== true) {
    return json({ ok: false, detail: "The ML-DSA-65 signature did not verify. A signature does not decrypt the file. Nothing was submitted." }, 400);
  }

  let previewDeployDataSet: (payloads: string[]) => Promise<{ ok: boolean; detail: string; results: Array<{ ok?: boolean; hash?: string; address?: string; detail?: string }> }>;
  try {
    ({ previewDeployDataSet } = await import("@/lib/midnight/preview-transfer.server"));
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : "The mint module did not load.";
    return json({ ok: false, detail: message.slice(0, 400) }, 502);
  }
  const payloads: string[] = [];
  for (let index = 0; index < raws.length; index += 1) {
    const payload = JSON.stringify({
      schema: "qv-data-nft-cell@1",
      objectId,
      index,
      count: raws.length,
      total,
      b64: chunks[index],
    });
    if (payload.length > 28000) return json({ ok: false, detail: "A cell did not fit the deploy limit. Nothing further was submitted." }, 400);
    payloads.push(payload);
  }
  const manifest = JSON.stringify({
    schema: "qv-data-nft@1",
    kind,
    supply,
    objectId,
    owner,
    title,
    total,
    commitment,
    pq: "ML-DSA-65",
    pkHash: bytesToHex(sha384(pk)),
    sigHash: bytesToHex(sha384(sig)),
    cells: payloads.length,
    privacy: "ciphertext-on-chain | ML-KEM-768 rekey on transfer | selective-disclosure via viewing-style key + Compact disclose()",
  });
  if (manifest.length > 28000) return json({ ok: false, detail: "The owner record did not fit one cell. Nothing was submitted." }, 400);
  payloads.push(manifest);
  let set: { ok: boolean; detail: string; results: Array<{ ok?: boolean; hash?: string; address?: string; detail?: string }> };
  try {
    set = await previewDeployDataSet(payloads);
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : "The mint function threw.";
    return json({ ok: false, detail: message.slice(0, 400) }, 502);
  }
  if (!set.ok || set.results.length !== payloads.length) {
    return json({ ok: false, detail: set.detail || "Midnight refused the dataset.", cells: set.results }, 502);
  }
  const cells = set.results.slice(0, -1).map((deployed, index) => ({
    index,
    tx: deployed.hash,
    url: deployed.hash ? `https://www.midnightexplorer.com/preview/tx/${deployed.hash}` : undefined,
    address: deployed.address,
  }));
  const ownerCell = set.results[set.results.length - 1];
  if (!ownerCell?.hash) return json({ ok: false, detail: "The owner record was not submitted.", cells }, 502);
  const manifestUrl = `https://www.midnightexplorer.com/preview/tx/${ownerCell.hash}`;
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await sql`
      insert into midnight_data_nft
        (object_id, owner, title, kind, supply, bytes, commitment, pq_alg, manifest_tx, manifest_url, manifest_address, cells)
      values
        (${objectId}, ${owner}, ${title}, ${kind}, ${supply}, ${total}, ${commitment}, ${"ML-DSA-65"}, ${ownerCell.hash}, ${manifestUrl}, ${ownerCell.address ?? ""}, ${JSON.stringify(cells)})
      on conflict (object_id) do nothing
    `;
  } catch {
    /* the chain record is the receipt; the index is optional */
  }
  return json({
    ok: true,
    objectId,
    owner,
    kind,
    supply,
    total,
    commitment,
    pk: bytesToHex(pk).slice(0, 16),
    manifestTx: ownerCell.hash,
    manifestUrl,
    manifestAddress: ownerCell.address,
    cells,
    detail: "Each ciphertext chunk is a Midnight Preview contract cell. The desk stored the transaction hashes only, not the file. The key file was not sent.",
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
