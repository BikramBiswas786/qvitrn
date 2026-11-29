import { hexToBytes } from "@noble/hashes/utils.js";
import {
  acceptMessage,
  bindMessage,
  deskIdFromPublicKey,
  disputeMessage,
  holdMessage,
  kemPublicFromHex,
  listMessage,
  openMessage,
  possessMessage,
  releaseMessage,
  verifyDesk,
  verifyPqWrap,
} from "./dataset-seal.mjs";

type CatalogRow = {
  object_id: string;
  owner: string;
  title?: string;
  price_tnight?: number | null;
};

type SealRow = {
  objectId: string;
  issuer: string;
  possessor: string;
  price: number | null;
  generation: number;
  kemCiphertextHex: string;
  aesNonceHex: string;
  aesCiphertextHex: string;
  plaintextSha384: string;
  possessorDsaPk: string | null;
  holder: string | null;
  payTx: string | null;
  buyerDesk: string | null;
  buyerKem: string | null;
  buyerWallet: string | null;
  buyerDsa: string | null;
  offerWrap: string | null;
  pqWrap: string | null;
};

type Store = {
  escrowPk: string;
  escrowSk: string;
  seals: Map<string, SealRow>;
};

const memory = globalThis as typeof globalThis & { __qvDatasetStore?: Store; __qvHeldTitles?: Map<string, string> };

export function rememberMarket(objectId: string, patch: { holder?: string | null; price?: number | null; payTx?: string | null; issuer?: string }) {
  const store = memory.__qvDatasetStore;
  if (!store || !/^[0-9a-f]{32}$/.test(objectId)) return;
  const current = store.seals.get(objectId);
  const next: SealRow = current
    ? { ...current, ...patch, price: patch.price === undefined ? current.price : patch.price }
    : {
        objectId,
        issuer: patch.issuer || patch.holder || "",
        possessor: patch.holder || "",
        price: patch.price ?? null,
        generation: 1,
        kemCiphertextHex: "",
        aesNonceHex: "",
        aesCiphertextHex: "",
        plaintextSha384: "",
        possessorDsaPk: null,
        holder: patch.holder ?? null,
        payTx: patch.payTx ?? null,
        buyerDesk: null,
        buyerKem: null,
        buyerWallet: null,
        buyerDsa: null,
        offerWrap: null,
        pqWrap: null,
      };
  store.seals.set(objectId, next);
}

function heldTitles() {
  if (!memory.__qvHeldTitles) memory.__qvHeldTitles = new Map();
  return memory.__qvHeldTitles;
}

function askOf(value: unknown) {
  const price = Number(value);
  return price === 1 || price === 2 || price === 3 ? price : null;
}

async function db() {
  const { getSql } = await import("@/lib/db");
  return getSql();
}

async function ensureTables(sql: Awaited<ReturnType<typeof db>>) {
  await sql`
    create table if not exists midnight_dataset_escrow (
      id text primary key,
      public_key text not null,
      escrow_sk text not null
    )
  `;
  await sql`
    create table if not exists midnight_dataset_seal (
      object_id text primary key,
      issuer text not null,
      possessor text not null,
      price_tnight integer,
      generation integer not null default 1,
      kem_ciphertext text not null,
      aes_nonce text not null,
      aes_ciphertext text not null,
      plaintext_sha384 text not null,
      possessor_dsa_pk text,
      holder text,
      pay_tx text,
      updated_at timestamptz not null default now()
    )
  `;
  await sql`alter table midnight_dataset_seal add column if not exists holder text`;
  await sql`alter table midnight_dataset_seal add column if not exists pay_tx text`;
  await sql`alter table midnight_dataset_seal add column if not exists buyer_desk text`;
  await sql`alter table midnight_dataset_seal add column if not exists buyer_kem text`;
  await sql`alter table midnight_dataset_seal add column if not exists buyer_wallet text`;
  await sql`alter table midnight_dataset_seal add column if not exists buyer_dsa text`;
  await sql`alter table midnight_dataset_seal add column if not exists offer_wrap text`;
  await sql`alter table midnight_dataset_seal add column if not exists pq_wrap text`;
  await sql`update midnight_dataset_seal set kem_ciphertext = '', aes_nonce = '', aes_ciphertext = '', offer_wrap = null where kem_ciphertext <> '' or aes_ciphertext <> '' or offer_wrap is not null`;
}

async function loadStore(catalog: CatalogRow[]): Promise<Store> {
  if (memory.__qvDatasetStore) return memory.__qvDatasetStore;
  try {
    const sql = await db();
    await ensureTables(sql);
    const escrowRows = await sql<{ public_key: string }>`
      select public_key from midnight_dataset_escrow where id = 'desk'
    `;
    const escrowPk = escrowRows[0]?.public_key ?? "";
    await sql`update midnight_dataset_escrow set escrow_sk = '' where id = 'desk'`;
    const escrowSk = "";
    const existing = await sql<{
      object_id: string;
      issuer: string;
      possessor: string;
      price_tnight: number | null;
      generation: number;
      kem_ciphertext: string;
      aes_nonce: string;
      aes_ciphertext: string;
      plaintext_sha384: string;
      possessor_dsa_pk: string | null;
      holder: string | null;
      pay_tx: string | null;
      buyer_desk: string | null;
      buyer_kem: string | null;
      buyer_wallet: string | null;
      buyer_dsa: string | null;
      offer_wrap: string | null;
      pq_wrap: string | null;
    }>`select object_id, issuer, possessor, price_tnight, generation, kem_ciphertext, aes_nonce, aes_ciphertext, plaintext_sha384, possessor_dsa_pk, holder, pay_tx, buyer_desk, buyer_kem, buyer_wallet, buyer_dsa, offer_wrap, pq_wrap from midnight_dataset_seal`;
    const seals = new Map<string, SealRow>();
    for (const row of existing) {
      seals.set(row.object_id, {
        objectId: row.object_id,
        issuer: row.issuer,
        possessor: row.possessor,
        price: askOf(row.price_tnight),
        generation: Number(row.generation) || 1,
        kemCiphertextHex: "",
        aesNonceHex: "",
        aesCiphertextHex: "",
        plaintextSha384: row.plaintext_sha384,
        possessorDsaPk: row.possessor_dsa_pk,
        holder: row.holder,
        payTx: row.pay_tx,
        buyerDesk: row.buyer_desk,
        buyerKem: row.buyer_kem,
        buyerWallet: row.buyer_wallet,
        buyerDsa: row.buyer_dsa,
        offerWrap: null,
        pqWrap: row.pq_wrap,
      });
    }
    const store = { escrowPk, escrowSk, seals };
    memory.__qvDatasetStore = store;
    return store;
  } catch {
    return memoryStore(catalog);
  }
}

function memoryStore(_catalog: CatalogRow[]): Store {
  if (memory.__qvDatasetStore) return memory.__qvDatasetStore;
  const store = { escrowPk: "", escrowSk: "", seals: new Map<string, SealRow>() };
  memory.__qvDatasetStore = store;
  return store;
}

async function commit(previousPossessor: string, row: SealRow) {
  const store = memory.__qvDatasetStore;
  try {
    const sql = await db();
    const rows = await sql<{ object_id: string }>`
      update midnight_dataset_seal set
        possessor = ${row.possessor},
        price_tnight = ${row.price},
        generation = ${row.generation},
        kem_ciphertext = ${row.kemCiphertextHex},
        aes_nonce = ${row.aesNonceHex},
        aes_ciphertext = ${row.aesCiphertextHex},
        plaintext_sha384 = ${row.plaintextSha384},
        possessor_dsa_pk = ${row.possessorDsaPk},
        holder = ${row.holder},
        pay_tx = ${row.payTx},
        buyer_desk = ${row.buyerDesk},
        buyer_kem = ${row.buyerKem},
        buyer_wallet = ${row.buyerWallet},
        buyer_dsa = ${row.buyerDsa},
        offer_wrap = ${row.offerWrap},
        pq_wrap = ${row.pqWrap},
        updated_at = now()
      where object_id = ${row.objectId}
        and possessor = ${previousPossessor}
        and generation = ${row.generation - 1}
      returning object_id
    `;
    if (!rows[0]) return false;
    store?.seals.set(row.objectId, row);
    return true;
  } catch {
    const current = store?.seals.get(row.objectId);
    if (!current || current.possessor !== previousPossessor || current.generation !== row.generation - 1) return false;
    store?.seals.set(row.objectId, row);
    return true;
  }
}

export function publicSeal(row: SealRow, fallbackPrice: number | null) {
  const price = askOf(row.price);
  const listed = Boolean(price) && !row.buyerDesk && row.possessor !== "escrow";
  return {
    issuer: row.issuer,
    possessor: row.possessor,
    possession: row.offerWrap ? "delivered" : row.buyerDesk ? "locked" : listed ? "listed" : "held",
    sealed: true,
    pq_seal: "ML-KEM-768+AES-256-GCM",
    plaintext_sha384: row.plaintextSha384,
    generation: row.generation,
    price_tnight: listed ? price : null,
    holder: row.holder,
    pay_tx: row.payTx,
    buyer_desk: row.buyerDesk,
    buyer_kem: row.buyerKem,
    buyer_wallet: row.buyerWallet,
    pq_wrap: publicPq(row.pqWrap, row.possessorDsaPk),
  };
}

export async function annotateCatalog<T extends CatalogRow>(items: T[]) {
  const store = await loadStore(items);
  const annotated = items.map((item) => {
    const seal = store.seals.get(item.object_id);
    if (!seal) return item;
    return { ...item, owner: seal.holder || seal.issuer, title: heldTitles().get(item.object_id) || item.title, ...publicSeal(seal, askOf(item.price_tnight)) };
  });
  const seen = new Set(annotated.map((item) => item.object_id));
  const extras: T[] = [];
  for (const seal of store.seals.values()) {
    if (seen.has(seal.objectId) || !seal.payTx) continue;
    extras.push({
      object_id: seal.objectId,
      owner: seal.holder || seal.issuer,
      title: heldTitles().get(seal.objectId) || "Dataset NFT",
      kind: "NFT",
      supply: 1,
      bytes: 0,
      commitment: seal.plaintextSha384,
      pq_alg: "ML-KEM-768+AES-256-GCM",
      manifest_tx: seal.payTx,
      manifest_url: `https://www.midnightexplorer.com/preview/tx/${seal.payTx}`,
      ...publicSeal(seal, null),
    } as unknown as T);
  }
  return {
    escrow_pk: store.escrowPk,
    items: [...extras, ...annotated],
  };
}

function publicPq(raw: string | null, dsaPk: string | null) {
  if (!raw) return null;
  try {
    const wrap = JSON.parse(raw) as { schema?: string; algorithm?: string; signatures?: string; ciphertextSha384?: string; kemPkSha384?: string; payTx?: string; mldsa?: string; slh?: string };
    return {
      schema: wrap.schema || "",
      algorithm: wrap.algorithm || "",
      signatures: wrap.signatures || "",
      ciphertextSha384: wrap.ciphertextSha384 || "",
      kemPkSha384: wrap.kemPkSha384 || "",
      payTx: wrap.payTx || "",
      mldsa: (wrap.mldsa || "").slice(0, 32),
      slh: (wrap.slh || "").slice(0, 32),
      verified: Boolean(dsaPk && verifyPqWrap(wrap, dsaPk)),
    };
  } catch {
    return null;
  }
}

function wrapPayload(row: SealRow) {
  return {
    objectId: row.objectId,
    generation: row.generation,
    plaintextSha384: row.plaintextSha384,
    kemCiphertextHex: row.kemCiphertextHex,
    aesNonceHex: row.aesNonceHex,
    aesCiphertextHex: row.aesCiphertextHex,
  };
}

export async function registerHeld(catalog: CatalogRow[], body: Record<string, unknown>) {
  if ("kemSk" in body || "dsaSk" in body || "opening-key" in body || "passphrase" in body || "shared" in body || "kemCiphertextHex" in body || "aesCiphertextHex" in body || "aesNonceHex" in body) {
    return { ok: false as const, status: 400, detail: "The file or an opening key was included. The server does not accept either. Nothing was recorded." };
  }
  const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
  const owner = typeof body.owner === "string" ? body.owner.trim() : "";
  const deskId = typeof body.deskId === "string" ? body.deskId.trim() : "";
  const dsaPkHex = typeof body.dsaPk === "string" ? body.dsaPk.trim() : "";
  const sig = typeof body.sig === "string" ? body.sig.trim() : "";
  const payRaw = typeof body.payTx === "string" ? body.payTx.replace(/^0x/i, "").trim().toLowerCase() : "";
  const kind = body.kind === "SFT" ? "SFT" : "NFT";
  const supply = kind === "SFT" ? Math.max(2, Math.min(1_000_000, Math.floor(Number(body.supply) || 2))) : 1;
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 160) : "";
  const wrap = {
    plaintextSha384: typeof body.plaintextSha384 === "string" ? body.plaintextSha384.trim() : "",
  };
  if (!/^[0-9a-f]{32}$/.test(objectId) || !owner.startsWith("mn_addr_preview") || !/^desk_[0-9a-f]{32}$/.test(deskId)) {
    return { ok: false as const, status: 400, detail: "A hold needs a Preview owner, an object id, and this device's desk id. Nothing was recorded." };
  }
  if (!/^[0-9a-f]{64}$/.test(payRaw) || !/^[0-9a-f]{96}$/.test(wrap.plaintextSha384)) {
    return { ok: false as const, status: 400, detail: "The wallet payment hash or the document hash is missing. Nothing was recorded." };
  }
  let claimed = "";
  try {
    claimed = deskIdFromPublicKey(hexToBytes(dsaPkHex));
  } catch {
    claimed = "";
  }
  if (claimed !== deskId || !verifyDesk(holdMessage(objectId, owner, deskId, wrap.plaintextSha384, payRaw), sig, dsaPkHex)) {
    return { ok: false as const, status: 400, detail: "The desk signature did not verify. Nothing was recorded." };
  }
  const pqRaw = typeof body.pqWrap === "string" ? body.pqWrap : "";
  let pq: { statement?: string; ciphertextSha384?: string; kemPkSha384?: string; payTx?: string } | null = null;
  try {
    pq = pqRaw ? JSON.parse(pqRaw) : null;
  } catch {
    pq = null;
  }
  if (!pq || !verifyPqWrap(pq, dsaPkHex) || !pq.statement?.includes(objectId) || !pq.statement.includes(wrap.plaintextSha384) || !pq.statement.includes(payRaw)) {
    return { ok: false as const, status: 400, detail: "The PQ wrap did not verify. Nothing was recorded." };
  }
  const store = await loadStore(catalog);
  if (store.seals.has(objectId)) {
    return { ok: false as const, status: 409, detail: "That object id is already held." };
  }
  const row: SealRow = {
    objectId,
    issuer: owner,
    possessor: deskId,
    price: null,
    generation: 1,
    kemCiphertextHex: "",
    aesNonceHex: "",
    aesCiphertextHex: "",
    plaintextSha384: wrap.plaintextSha384,
    possessorDsaPk: dsaPkHex,
    holder: owner,
    payTx: payRaw,
    buyerDesk: null,
    buyerKem: null,
    buyerWallet: null,
    buyerDsa: null,
    offerWrap: null,
    pqWrap: pqRaw,
  };
  store.seals.set(objectId, row);
  heldTitles().set(objectId, title || "Dataset NFT");
  try {
    const sql = await db();
    await sql`
      insert into midnight_data_nft
        (object_id, owner, title, kind, supply, bytes, commitment, pq_alg, manifest_tx, manifest_url, manifest_address, cells)
      values
        (${objectId}, ${owner}, ${title || "Dataset NFT"}, ${kind}, ${supply}, ${0}, ${wrap.plaintextSha384}, ${"ML-KEM-768+AES-256-GCM+ML-DSA-65+SLH-DSA-SHA2-128f"}, ${payRaw}, ${`https://www.midnightexplorer.com/preview/tx/${payRaw}`}, ${""}, ${pqRaw})
      on conflict (object_id) do nothing
    `;
  } catch {
    /* index insert is retried on list */
  }
  try {
    const sql = await db();
    await sql`
      insert into midnight_dataset_seal
        (object_id, issuer, possessor, price_tnight, generation, kem_ciphertext, aes_nonce, aes_ciphertext, plaintext_sha384, possessor_dsa_pk, holder, pay_tx, pq_wrap)
      values
        (${row.objectId}, ${row.issuer}, ${row.possessor}, ${row.price}, ${row.generation}, ${row.kemCiphertextHex}, ${row.aesNonceHex}, ${row.aesCiphertextHex}, ${row.plaintextSha384}, ${row.possessorDsaPk}, ${row.holder}, ${row.payTx}, ${row.pqWrap})
      on conflict (object_id) do nothing
    `;
  } catch {
    /* the in-process seal is enough for this desk when the database is down */
  }
  return {
    ok: true as const,
    status: 200,
    objectId,
    owner,
    payTx: payRaw,
    pqWrap: publicPq(pqRaw, dsaPkHex),
    manifestUrl: `https://www.midnightexplorer.com/preview/tx/${payRaw}`,
    kind,
    supply,
    detail: `Held by ${owner}. ${kind} supply ${supply}. The payment is the chain receipt. The file is not on the server.`,
  };
}

export async function possessDataset(catalog: CatalogRow[], body: Record<string, unknown>) {
  const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
  const deskId = typeof body.deskId === "string" ? body.deskId.trim() : "";
  const kemPkHex = typeof body.kemPk === "string" ? body.kemPk.trim() : "";
  const dsaPkHex = typeof body.dsaPk === "string" ? body.dsaPk.trim() : "";
  const sig = typeof body.sig === "string" ? body.sig.trim() : "";
  const wallet = typeof body.wallet === "string" ? body.wallet.trim() : "";
  const payRaw = typeof body.payTx === "string" ? body.payTx.replace(/^0x/i, "").trim().toLowerCase() : "";
  const payTx = /^[0-9a-f]{64}$/.test(payRaw) ? payRaw : "";
  const kemPk = kemPublicFromHex(kemPkHex);
  if (!kemPk || !/^desk_[0-9a-f]{32}$/.test(deskId)) {
    return { ok: false as const, status: 400, detail: "Log in on this page first. The desk key was not valid." };
  }
  let claimed = "";
  try {
    claimed = deskIdFromPublicKey(hexToBytes(dsaPkHex));
  } catch {
    claimed = "";
  }
  if (claimed !== deskId || !verifyDesk(possessMessage(objectId, deskId, kemPkHex), sig, dsaPkHex)) {
    return { ok: false as const, status: 400, detail: "The desk signature did not verify. Possession was not moved." };
  }
  if (!wallet.startsWith("mn_addr_preview") || !payTx) {
    return { ok: false as const, status: 400, detail: "Connect a Preview wallet and sign the shielded receipt first. Nothing was moved." };
  }
  const store = await loadStore(catalog);
  const current = store.seals.get(objectId);
  if (!current || current.possessor === "escrow") {
    return { ok: false as const, status: 409, detail: "This listing is not held by a seller browser. The server cannot open it." };
  }
  if (!askOf(current.price) || current.buyerDesk) {
    return { ok: false as const, status: 409, detail: "This dataset is not waiting for a buyer." };
  }
  const row: SealRow = {
    ...current,
    generation: current.generation + 1,
    payTx,
    buyerDesk: deskId,
    buyerKem: kemPkHex,
    buyerWallet: wallet,
    buyerDsa: dsaPkHex,
  };
  if (!(await commit(current.possessor, row))) {
    return { ok: false as const, status: 409, detail: "The payment record did not stick. The seal was not moved." };
  }
  return {
    ok: true as const,
    status: 200,
    issuer: row.issuer,
    possessor: row.possessor,
    generation: row.generation,
    holder: current.holder,
    pay_tx: payTx,
    detail: `Receipt ${payTx} is locked. The seller is not paid until your browser checks the seal against the listing hash. The server cannot read the file.`,
  };
}

export async function openDataset(_catalog: CatalogRow[], _body: Record<string, unknown>) {
  return { ok: false as const, status: 404, detail: "The file is not on the server. Open it on the device that sealed it, or from the zip you saved. The server has the hash and the receipt only." };
}

export async function relistDataset(catalog: CatalogRow[], body: Record<string, unknown>) {
  const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
  const deskId = typeof body.deskId === "string" ? body.deskId.trim() : "";
  const price = Number(body.price);
  const sig = typeof body.sig === "string" ? body.sig.trim() : "";
  if (price !== 1 && price !== 2 && price !== 3) {
    return { ok: false as const, status: 400, detail: "The ask is 1, 2, or 3 tNIGHT." };
  }
  const store = await loadStore(catalog);
  const current = store.seals.get(objectId);
  if (!current) {
    return { ok: false as const, status: 404, detail: "This NFT is not in the index. Nothing was listed." };
  }
  if (current.possessor !== deskId || !current.possessorDsaPk) {
    return { ok: false as const, status: 403, detail: "This browser's desk is not the one that holds the NFT. List from the browser that sealed it. Nothing was listed." };
  }
  if (!verifyDesk(listMessage(objectId, deskId, price), sig, current.possessorDsaPk)) {
    return { ok: false as const, status: 400, detail: "The desk signature did not verify. The reading stayed with you." };
  }
  const row: SealRow = {
    ...current,
    price,
    generation: current.generation + 1,
    buyerDesk: null,
    buyerKem: null,
    buyerWallet: null,
    buyerDsa: null,
    offerWrap: null,
  };
  if (!(await commit(deskId, row))) {
    return { ok: false as const, status: 409, detail: "The listing did not stick. The seal was not changed." };
  }
  return {
    ok: true as const,
    status: 200,
    issuer: row.issuer,
    price,
    generation: row.generation,
    detail: `Listed for ${price} tNIGHT. The ciphertext stays sealed to your key. The server cannot open it.`,
  };
}

export async function releaseDataset(catalog: CatalogRow[], body: Record<string, unknown>) {
  if ("kemCiphertextHex" in body || "aesCiphertextHex" in body || "aesNonceHex" in body || "kemSk" in body) {
    return { ok: false as const, status: 400, detail: "The file was included. The server does not accept it. Nothing was delivered." };
  }
  const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
  const deskId = typeof body.deskId === "string" ? body.deskId.trim() : "";
  const sig = typeof body.sig === "string" ? body.sig.trim() : "";
  const incoming = { plaintextSha384: typeof body.plaintextSha384 === "string" ? body.plaintextSha384 : "" };
  const store = await loadStore(catalog);
  const current = store.seals.get(objectId);
  if (!current || current.possessor !== deskId || !current.possessorDsaPk || !current.buyerDesk || !current.buyerKem || !current.buyerDsa) {
    return { ok: false as const, status: 409, detail: "There is no paid buyer for this seal." };
  }
  if (current.offerWrap) return { ok: false as const, status: 409, detail: "A delivery is already waiting for the buyer to check." };
  if (incoming.plaintextSha384 !== current.plaintextSha384) {
    return { ok: false as const, status: 400, detail: "The hash does not match this document. Nothing was delivered." };
  }
  if (!verifyDesk(releaseMessage(objectId, deskId, current.buyerDesk, incoming), sig, current.possessorDsaPk)) {
    return { ok: false as const, status: 400, detail: "The seller signature did not verify. Nothing was delivered." };
  }
  const row: SealRow = {
    ...current,
    generation: current.generation + 1,
    offerWrap: "released",
    kemCiphertextHex: "",
    aesNonceHex: "",
    aesCiphertextHex: "",
  };
  if (!(await commit(deskId, row))) {
    return { ok: false as const, status: 409, detail: "The delivery did not stick. The seal was not changed." };
  }
  return {
    ok: true as const,
    status: 200,
    detail: "Released. The server has no copy of the file. Give the buyer the zip. The receipt stays locked until they check the hash.",
  };
}

function settledRow(current: SealRow, offer: { kemCiphertextHex: string; aesNonceHex: string; aesCiphertextHex: string }): SealRow {
  return {
    ...current,
    possessor: current.buyerDesk || current.possessor,
    price: null,
    generation: current.generation + 1,
    kemCiphertextHex: offer.kemCiphertextHex,
    aesNonceHex: offer.aesNonceHex,
    aesCiphertextHex: offer.aesCiphertextHex,
    possessorDsaPk: current.buyerDsa,
    holder: current.buyerWallet,
    buyerDesk: null,
    buyerKem: null,
    buyerWallet: null,
    buyerDsa: null,
    offerWrap: null,
  };
}

export async function offerDataset(catalog: CatalogRow[], body: Record<string, unknown>) {
  const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
  const deskId = typeof body.deskId === "string" ? body.deskId.trim() : "";
  const sig = typeof body.sig === "string" ? body.sig.trim() : "";
  const store = await loadStore(catalog);
  const row = store.seals.get(objectId);
  if (row?.offerWrap !== "released" || row.buyerDesk !== deskId || !row.buyerDsa) {
    return { ok: false as const, status: 404, detail: "There is no release for this desk. The server has no file to send." };
  }
  if (!verifyDesk(openMessage(objectId, deskId), sig, row.buyerDsa)) {
    return { ok: false as const, status: 403, detail: "The buyer signature did not verify." };
  }
  return { ok: true as const, status: 200, plaintextSha384: row.plaintextSha384, detail: "Released. The server has the hash only. Check the zip the seller gave you." };
}

export async function acceptDataset(catalog: CatalogRow[], body: Record<string, unknown>) {
  const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
  const deskId = typeof body.deskId === "string" ? body.deskId.trim() : "";
  const sig = typeof body.sig === "string" ? body.sig.trim() : "";
  const store = await loadStore(catalog);
  const current = store.seals.get(objectId);
  if (!current || current.offerWrap !== "released" || current.buyerDesk !== deskId || !current.buyerDsa) {
    return { ok: false as const, status: 409, detail: "There is no release to accept." };
  }
  if (!verifyDesk(acceptMessage(objectId, deskId, current.plaintextSha384), sig, current.buyerDsa)) {
    return { ok: false as const, status: 400, detail: "The buyer signature did not verify. The receipt stays locked." };
  }
  const row = settledRow(current, { kemCiphertextHex: "", aesNonceHex: "", aesCiphertextHex: "" });
  if (!(await commit(current.possessor, row))) {
    return { ok: false as const, status: 409, detail: "The accept did not stick. The receipt stays locked." };
  }
  return { ok: true as const, status: 200, detail: "Check passed. The seal now belongs to the buyer. The locked receipt is released to the seller. The server did not open the file." };
}

export async function disputeDataset(catalog: CatalogRow[], body: Record<string, unknown>) {
  if ("kemSk" in body || "dsaSk" in body || "shared" in body || "passphrase" in body) {
    return { ok: false as const, status: 400, detail: "An opening key was included. The server does not accept it. The file was not read." };
  }
  const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
  const deskId = typeof body.deskId === "string" ? body.deskId.trim() : "";
  const sig = typeof body.sig === "string" ? body.sig.trim() : "";
  const store = await loadStore(catalog);
  const current = store.seals.get(objectId);
  if (current?.offerWrap !== "released" || current.buyerDesk !== deskId || !current.buyerDsa) {
    return { ok: false as const, status: 409, detail: "There is no delivery to check." };
  }
  if (!verifyDesk(disputeMessage(objectId, deskId), sig, current.buyerDsa)) {
    return { ok: false as const, status: 400, detail: "The buyer signature did not verify." };
  }
  const row: SealRow = {
    ...current,
    generation: current.generation + 1,
    buyerDesk: null,
    buyerKem: null,
    buyerWallet: null,
    buyerDsa: null,
    offerWrap: null,
  };
  if (!(await commit(current.possessor, row))) {
    return { ok: false as const, status: 409, detail: "The rejection did not stick. The receipt stays locked." };
  }
  return { ok: true as const, status: 200, detail: "The buyer rejected the delivery. No opening key was sent. The server did not read the file. The seller's copy is unchanged." };
}

export async function bindHolder(catalog: CatalogRow[], body: Record<string, unknown>) {
  const deskId = typeof body.deskId === "string" ? body.deskId.trim() : "";
  const wallet = typeof body.wallet === "string" ? body.wallet.trim() : "";
  const dsaPkHex = typeof body.dsaPk === "string" ? body.dsaPk.trim() : "";
  const sig = typeof body.sig === "string" ? body.sig.trim() : "";
  if (!wallet.startsWith("mn_addr_preview") || !/^desk_[0-9a-f]{32}$/.test(deskId)) {
    return { ok: false as const, status: 400, detail: "Connect a Preview wallet first." };
  }
  let claimed = "";
  try {
    claimed = deskIdFromPublicKey(hexToBytes(dsaPkHex));
  } catch {
    claimed = "";
  }
  if (claimed !== deskId || !verifyDesk(bindMessage(deskId, wallet), sig, dsaPkHex)) {
    return { ok: false as const, status: 400, detail: "The wallet bind signature did not verify." };
  }
  const store = await loadStore(catalog);
  let bound = 0;
  for (const row of store.seals.values()) {
    if (row.possessor !== deskId || !row.possessorDsaPk) continue;
    if (!verifyDesk(bindMessage(deskId, wallet), sig, row.possessorDsaPk)) continue;
    row.holder = wallet;
    bound += 1;
    try {
      const sql = await db();
      await sql`update midnight_dataset_seal set holder = ${wallet}, updated_at = now() where object_id = ${row.objectId} and possessor = ${deskId}`;
    } catch {
      /* memory store already updated */
    }
  }
  return { ok: true as const, status: 200, holder: wallet, bound, detail: bound ? `${bound} holding${bound === 1 ? "" : "s"} now show under this wallet.` : "This wallet holds nothing yet. Buy from the market." };
}
