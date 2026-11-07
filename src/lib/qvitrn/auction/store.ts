import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { BatchRecord } from "./types.ts";

/** Persistence behind the auction engine. Swap implementations per host. */
export interface AuctionStore {
  getBatch(height: number): Promise<BatchRecord | null>;
  putBatch(batch: BatchRecord): Promise<void>;
  listHeights(): Promise<number[]>;
}

/** In-memory store. Fine for tests and a single serverless isolate. */
export class MemoryAuctionStore implements AuctionStore {
  private readonly batches = new Map<number, BatchRecord>();

  async getBatch(height: number): Promise<BatchRecord | null> {
    return this.batches.get(height) ?? null;
  }

  async putBatch(batch: BatchRecord): Promise<void> {
    this.batches.set(batch.height, structuredClone(batch));
  }

  async listHeights(): Promise<number[]> {
    return [...this.batches.keys()].sort((a, b) => a - b);
  }
}

/**
 * JSON file store. Works on a durable disk (local preview). On ephemeral
 * serverless filesystems the file is best-effort within one instance only —
 * pair with MemoryAuctionStore or an external DB for production.
 */
export class FileAuctionStore implements AuctionStore {
  private readonly path: string;
  constructor(path: string) {
    this.path = path;
  }

  private async readAll(): Promise<Record<string, BatchRecord>> {
    try {
      const raw = await readFile(this.path, "utf8");
      return JSON.parse(raw) as Record<string, BatchRecord>;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT") return {};
      throw err;
    }
  }

  private async writeAll(data: Record<string, BatchRecord>): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(data), "utf8");
    await writeFile(this.path, JSON.stringify(data), "utf8");
    // Best-effort cleanup of tmp; ignore failures on exotic FS.
    try {
      const { unlink } = await import("node:fs/promises");
      await unlink(tmp);
    } catch {
      /* ignore */
    }
  }

  async getBatch(height: number): Promise<BatchRecord | null> {
    const all = await this.readAll();
    return all[String(height)] ?? null;
  }

  async putBatch(batch: BatchRecord): Promise<void> {
    const all = await this.readAll();
    all[String(batch.height)] = batch;
    await this.writeAll(all);
  }

  async listHeights(): Promise<number[]> {
    const all = await this.readAll();
    return Object.keys(all)
      .map(Number)
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);
  }
}

let defaultStore: AuctionStore | null = null;

/** Process-wide default store. A file path keeps batches across a process restart on a disk. */
export function getDefaultAuctionStore(): AuctionStore {
  if (!defaultStore) {
    const path = process.env.AUCTION_STORE_PATH?.trim();
    defaultStore = path ? new FileAuctionStore(path) : new MemoryAuctionStore();
  }
  return defaultStore;
}

export function setDefaultAuctionStore(store: AuctionStore): void {
  defaultStore = store;
}
