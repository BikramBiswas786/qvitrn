import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import {
  deskIdFromPublicKey,
  holdMessage,
  kemPublicFromHex,
  kemSecretFromHex,
  openMessage,
  openSeal,
  possessMessage,
  relistMessage,
  rewrapSeal,
  sealTo,
  verifyDesk,
  bindMessage,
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
};

type Store = {
  escrowPk: string;
  escrowSk: string;
  seals: Map<string, SealRow>;
};

const memory = globalThis as typeof globalThis & { __qvDatasetStore?: Store; __qvHeldTitles?: Map<string, string> };

function heldTitles() {
  if (!memory.__qvHeldTitles) memory.__qvHeldTitles = new Map();
  return memory.__qvHeldTitles;
}

function askOf(value: number | null | undefined) {
  return value === 1 || value === 2 || value === 3 ? value : null;
}

function hexKey(value: string) {
  return hexToBytes(value);
}

function freshReading(title: string) {
  const sample = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
  return `qv-dataset-reading@1\ntitle: ${title}\nsample: ${sample}\nThis reading is the sealed dataset. The market page does not store it.`;
}

function sealFromRow(row: SealRow) {
  return {
    kemCiphertextHex: row.kemCiphertextHex,
    aesNonceHex: row.aesNonceHex,
    aesCiphertextHex: row.aesCiphertextHex,
    plaintextSha384: row.plaintextSha384,
  };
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
}

async function loadStore(catalog: CatalogRow[]): Promise<Store> {
  if (memory.__qvDatasetStore) return memory.__qvDatasetStore;
  try {
    const sql = await db();
    await ensureTables(sql);
    const escrowRows = await sql<{ public_key: string; escrow_sk: string }>`
      select public_key, escrow_sk from midnight_dataset_escrow where id = 'desk'
    `;
    let escrowPk = escrowRows[0]?.public_key ?? "";
    let escrowSk = escrowRows[0]?.escrow_sk ?? "";
    if (!escrowPk || !escrowSk) {
      const keys = ml_kem768.keygen();
      escrowPk = bytesToHex(keys.publicKey);
      escrowSk = bytesToHex(keys.secretKey);
      await sql`
        insert into midnight_dataset_escrow (id, public_key, escrow_sk)
        values ('desk', ${escrowPk}, ${escrowSk})
        on conflict (id) do nothing
      `;
      const again = await sql<{ public_key: string; escrow_sk: string }>`
        select public_key, escrow_sk from midnight_dataset_escrow where id = 'desk'
      `;
      escrowPk = again[0]?.public_key || escrowPk;
      escrowSk = again[0]?.escrow_sk || escrowSk;
    }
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
    }>`select object_id, issuer, possessor, price_tnight, generation, kem_ciphertext, aes_nonce, aes_ciphertext, plaintext_sha384, possessor_dsa_pk, holder, pay_tx from midnight_dataset_seal`;
    const seals = new Map<string, SealRow>();
    for (const row of existing) {
      seals.set(row.object_id, {
        objectId: row.object_id,
        issuer: row.issuer,
        possessor: row.possessor,
        price: askOf(row.price_tnight),
        generation: Number(row.generation) || 1,
        kemCiphertextHex: row.kem_ciphertext,
        aesNonceHex: row.aes_nonce,
        aesCiphertextHex: row.aes_ciphertext,
        plaintextSha384: row.plaintext_sha384,
        possessorDsaPk: row.possessor_dsa_pk,
        holder: row.holder,
        payTx: row.pay_tx,
      });
    }
    const pk = hexKey(escrowPk);
    for (const item of catalog) {
      if (seals.has(item.object_id)) continue;
      const sealed = sealTo(freshReading(item.title || "Dataset NFT"), pk, item.object_id);
      const row: SealRow = {
        objectId: item.object_id,
        issuer: item.owner,
        possessor: "escrow",
        price: askOf(item.price_tnight),
        generation: 1,
        kemCiphertextHex: sealed.kemCiphertextHex,
        aesNonceHex: sealed.aesNonceHex,
        aesCiphertextHex: sealed.aesCiphertextHex,
        plaintextSha384: sealed.plaintextSha384,
        possessorDsaPk: null,
        holder: null,
        payTx: null,
      };
      seals.set(item.object_id, row);
      await sql`
        insert into midnight_dataset_seal
          (object_id, issuer, possessor, price_tnight, generation, kem_ciphertext, aes_nonce, aes_ciphertext, plaintext_sha384, possessor_dsa_pk, holder, pay_tx)
        values
          (${row.objectId}, ${row.issuer}, ${row.possessor}, ${row.price}, ${row.generation}, ${row.kemCiphertextHex}, ${row.aesNonceHex}, ${row.aesCiphertextHex}, ${row.plaintextSha384}, ${row.possessorDsaPk}, ${row.holder}, ${row.payTx})
        on conflict (object_id) do nothing
      `;
    }
    const store = { escrowPk, escrowSk, seals };
    memory.__qvDatasetStore = store;
    return store;
  } catch {
    return memoryStore(catalog);
  }
}

function memoryStore(catalog: CatalogRow[]): Store {
  if (memory.__qvDatasetStore) return memory.__qvDatasetStore;
  const keys = ml_kem768.keygen();
  const seals = new Map<string, SealRow>();
  for (const item of catalog) {
    const sealed = sealTo(freshReading(item.title || "Dataset NFT"), keys.publicKey, item.object_id);
    seals.set(item.object_id, {
      objectId: item.object_id,
      issuer: item.owner,
      possessor: "escrow",
      price: askOf(item.price_tnight),
      generation: 1,
      kemCiphertextHex: sealed.kemCiphertextHex,
      aesNonceHex: sealed.aesNonceHex,
      aesCiphertextHex: sealed.aesCiphertextHex,
      plaintextSha384: sealed.plaintextSha384,
      possessorDsaPk: null,
      holder: null,
      payTx: null,
    });
  }
  const store = { escrowPk: bytesToHex(keys.publicKey), escrowSk: bytesToHex(keys.secretKey), seals };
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
  const listed = row.possessor === "escrow";
  return {
    issuer: row.issuer,
    possessor: listed ? "escrow" : row.possessor,
    possession: listed ? "escrow" : "held",
    sealed: true,
    pq_seal: "ML-KEM-768+AES-256-GCM",
    plaintext_sha384: row.plaintextSha384,
    generation: row.generation,
    price_tnight: listed ? askOf(row.price) ?? fallbackPrice : null,
    holder: listed ? null : row.holder,
    pay_tx: row.payTx,
  };
}

export async function annotateCatalog<T extends CatalogRow>(items: T[]) {
  const store = await loadStore(items);
  const annotated = items.map((item) => {
    const seal = store.seals.get(item.object_id);
    if (!seal) return item;
    return { ...item, owner: seal.issuer, title: heldTitles().get(item.object_id) || item.title, ...publicSeal(seal, askOf(item.price_tnight)) };
  });
  const seen = new Set(annotated.map((item) => item.object_id));
  const extras: T[] = [];
  for (const seal of store.seals.values()) {
    if (seen.has(seal.objectId) || !seal.payTx) continue;
    extras.push({
      object_id: seal.objectId,
      owner: seal.issuer,
      title: heldTitles().get(seal.objectId) || "Dataset NFT",
      kind: "NFT",
      supply: 1,
      bytes: 0,
      commitment: seal.plaintextSha384,
      pq_alg: "ML-KEM-768+AES-256-GCM",
      manifest_tx: seal.payTx,
      manifest_url: `https://www.midnightexplorer.com/preview/tx/${seal.payTx}`,
      price_tnight: seal.price,
      ...publicSeal(seal, null),
    } as T);
  }
  return {
    escrow_pk: store.escrowPk,
    items: [...extras, ...annotated],
  };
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
  const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
  const owner = typeof body.owner === "string" ? body.owner.trim() : "";
  const deskId = typeof body.deskId === "string" ? body.deskId.trim() : "";
  const dsaPkHex = typeof body.dsaPk === "string" ? body.dsaPk.trim() : "";
  const sig = typeof body.sig === "string" ? body.sig.trim() : "";
  const payRaw = typeof body.payTx === "string" ? body.payTx.replace(/^0x/i, "").trim().toLowerCase() : "";
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 80) : "Dataset NFT";
  const wrap = {
    kemCiphertextHex: typeof body.kemCiphertextHex === "string" ? body.kemCiphertextHex.trim() : "",
    aesNonceHex: typeof body.aesNonceHex === "string" ? body.aesNonceHex.trim() : "",
    aesCiphertextHex: typeof body.aesCiphertextHex === "string" ? body.aesCiphertextHex.trim() : "",
    plaintextSha384: typeof body.plaintextSha384 === "string" ? body.plaintextSha384.trim() : "",
  };
  if (!/^[0-9a-f]{32}$/.test(objectId) || !owner.startsWith("mn_addr_preview") || !/^desk_[0-9a-f]{32}$/.test(deskId)) {
    return { ok: false as const, status: 400, detail: "A hold needs a Preview owner, an object id, and this device's desk id. Nothing was recorded." };
  }
  if (!/^[0-9a-f]{64}$/.test(payRaw) || !/^[0-9a-f]{96}$/.test(wrap.plaintextSha384)) {
    return { ok: false as const, status: 400, detail: "The wallet payment hash or the document hash is missing. Nothing was recorded." };
  }
  if (wrap.aesCiphertextHex.length < 2 || wrap.aesCiphertextHex.length > 400_000 || wrap.kemCiphertextHex.length < 2) {
    return { ok: false as const, status: 400, detail: "The sealed document is missing or too large. Nothing was recorded." };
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
    kemCiphertextHex: wrap.kemCiphertextHex,
    aesNonceHex: wrap.aesNonceHex,
    aesCiphertextHex: wrap.aesCiphertextHex,
    plaintextSha384: wrap.plaintextSha384,
    possessorDsaPk: dsaPkHex,
    holder: owner,
    payTx: payRaw,
  };
  store.seals.set(objectId, row);
  heldTitles().set(objectId, title || "Dataset NFT");
  try {
    const sql = await db();
    await sql`
      insert into midnight_dataset_seal
        (object_id, issuer, possessor, price_tnight, generation, kem_ciphertext, aes_nonce, aes_ciphertext, plaintext_sha384, possessor_dsa_pk, holder, pay_tx)
      values
        (${row.objectId}, ${row.issuer}, ${row.possessor}, ${row.price}, ${row.generation}, ${row.kemCiphertextHex}, ${row.aesNonceHex}, ${row.aesCiphertextHex}, ${row.plaintextSha384}, ${row.possessorDsaPk}, ${row.holder}, ${row.payTx})
      on conflict (object_id) do nothing
    `;
    await sql`
      insert into midnight_data_nft
        (object_id, owner, title, kind, supply, bytes, commitment, pq_alg, manifest_tx, manifest_url, manifest_address, cells)
      values
        (${objectId}, ${owner}, ${title || "Dataset NFT"}, ${"NFT"}, ${1}, ${0}, ${wrap.plaintextSha384}, ${"ML-KEM-768+AES-256-GCM"}, ${payRaw}, ${`https://www.midnightexplorer.com/preview/tx/${payRaw}`}, ${""}, ${"[]"})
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
    manifestUrl: `https://www.midnightexplorer.com/preview/tx/${payRaw}`,
    detail: `Held by ${owner}. The payment is the chain receipt. Read, download, or list it from Portfolio on this device. The opening key does not leave this browser.`,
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
  const item = catalog.find((row) => row.object_id === objectId);
  if (!item) return { ok: false as const, status: 404, detail: "That dataset is not on this desk." };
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
    return { ok: false as const, status: 400, detail: "Connect a Preview wallet and pay the listed tNIGHT first. Nothing was moved." };
  }
  const store = await loadStore(catalog);
  const current = store.seals.get(objectId);
  if (!current || current.possessor !== "escrow") {
    return { ok: false as const, status: 409, detail: "This dataset is not in escrow. Someone already holds the reading." };
  }
  const escrowSk = kemSecretFromHex(store.escrowSk);
  if (!escrowSk) return { ok: false as const, status: 502, detail: "Escrow is not ready. Possession was not moved." };
  let next;
  try {
    next = rewrapSeal(sealFromRow(current), escrowSk, kemPk, objectId);
  } catch {
    return { ok: false as const, status: 502, detail: "The escrow wrap did not open. Possession was not moved." };
  }
  const row: SealRow = {
    ...current,
    possessor: deskId,
    price: null,
    generation: current.generation + 1,
    kemCiphertextHex: next.kemCiphertextHex,
    aesNonceHex: next.aesNonceHex,
    aesCiphertextHex: next.aesCiphertextHex,
    plaintextSha384: next.plaintextSha384,
    possessorDsaPk: dsaPkHex,
    holder: wallet,
    payTx,
  };
  if (!(await commit("escrow", row))) {
    return { ok: false as const, status: 409, detail: "This dataset just left escrow. Possession was not moved." };
  }
  return {
    ok: true as const,
    status: 200,
    issuer: row.issuer,
    possessor: row.possessor,
    generation: row.generation,
    wrap: wrapPayload(row),
    holder: wallet,
    pay_tx: payTx,
    detail: `Paid on Preview (${payTx}). The seal is now held by ${wallet}. The previous opening key is void.`,
  };
}

export async function openDataset(catalog: CatalogRow[], body: Record<string, unknown>) {
  const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
  const deskId = typeof body.deskId === "string" ? body.deskId.trim() : "";
  const sig = typeof body.sig === "string" ? body.sig.trim() : "";
  const store = await loadStore(catalog);
  const row = store.seals.get(objectId);
  if (!row || row.possessor === "escrow" || row.possessor !== deskId || !row.possessorDsaPk) {
    return { ok: false as const, status: 403, detail: "This desk does not hold the opening key." };
  }
  if (!verifyDesk(openMessage(objectId, deskId), sig, row.possessorDsaPk)) {
    return { ok: false as const, status: 403, detail: "The desk signature did not verify. The reading stayed sealed." };
  }
  return { ok: true as const, status: 200, issuer: row.issuer, wrap: wrapPayload(row) };
}

export async function relistDataset(catalog: CatalogRow[], body: Record<string, unknown>) {
  const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
  const deskId = typeof body.deskId === "string" ? body.deskId.trim() : "";
  const price = Number(body.price);
  const sig = typeof body.sig === "string" ? body.sig.trim() : "";
  const incoming = {
    kemCiphertextHex: typeof body.kemCiphertextHex === "string" ? body.kemCiphertextHex : "",
    aesNonceHex: typeof body.aesNonceHex === "string" ? body.aesNonceHex : "",
    aesCiphertextHex: typeof body.aesCiphertextHex === "string" ? body.aesCiphertextHex : "",
    plaintextSha384: typeof body.plaintextSha384 === "string" ? body.plaintextSha384 : "",
  };
  if (price !== 1 && price !== 2 && price !== 3) {
    return { ok: false as const, status: 400, detail: "The ask is 1, 2, or 3 tNIGHT." };
  }
  const store = await loadStore(catalog);
  const current = store.seals.get(objectId);
  if (!current || current.possessor !== deskId || !current.possessorDsaPk) {
    return { ok: false as const, status: 403, detail: "Only the desk holding the reading can trade it." };
  }
  if (!verifyDesk(relistMessage(objectId, deskId, price, incoming), sig, current.possessorDsaPk)) {
    return { ok: false as const, status: 400, detail: "The desk signature did not verify. The reading stayed with you." };
  }
  const escrowPk = kemPublicFromHex(store.escrowPk);
  const escrowSk = kemSecretFromHex(store.escrowSk);
  if (!escrowPk || !escrowSk) return { ok: false as const, status: 502, detail: "Escrow is not ready." };
  let opened = "";
  try {
    opened = openSeal(incoming, escrowSk, objectId);
  } catch {
    return { ok: false as const, status: 400, detail: "The returned wrap was not sealed to the desk escrow. Nothing was listed." };
  }
  const next = sealTo(opened, escrowPk, objectId);
  const row: SealRow = {
    ...current,
    possessor: "escrow",
    price,
    generation: current.generation + 1,
    kemCiphertextHex: next.kemCiphertextHex,
    aesNonceHex: next.aesNonceHex,
    aesCiphertextHex: next.aesCiphertextHex,
    plaintextSha384: next.plaintextSha384,
    possessorDsaPk: null,
    holder: null,
    payTx: current.payTx,
  };
  if (!(await commit(deskId, row))) {
    return { ok: false as const, status: 409, detail: "The listing did not stick. Your desk still holds the previous key." };
  }
  return {
    ok: true as const,
    status: 200,
    issuer: row.issuer,
    price,
    generation: row.generation,
    detail: `Listed again for ${price} tNIGHT. Your opening key no longer works. The minting authority is still the issuer.`,
  };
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
