// One sealed qv-group-store@1 record in IndexedDB on this device. Ciphertext only; see lib/continuity/groupstore.mjs.
const DB = "qvitrn-groups";
const STORE = "records";
const KEY = "lattice-note";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB unavailable"));
  });
}

async function run<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = act(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
    });
  } finally {
    db.close();
  }
}

export function hasGroupStore() {
  return typeof indexedDB !== "undefined";
}
export async function loadGroupRecord(): Promise<unknown> {
  if (!hasGroupStore()) return null;
  return (await run("readonly", (store) => store.get(KEY))) ?? null;
}
export async function saveGroupRecord(record: unknown) {
  await run("readwrite", (store) => store.put(record, KEY));
}
export async function forgetGroupRecord() {
  await run("readwrite", (store) => store.delete(KEY));
}
