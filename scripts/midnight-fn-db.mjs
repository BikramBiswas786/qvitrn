/**
 * Store for the Midnight seal function (/api/rail/midnight on Vercel).
 * DATABASE_URL wins when set. Without it, PGLite runs in memory in this instance:
 * the quota and nonce tables start empty on every cold start and are not shared
 * between instances. Migrations are inlined at build time (__QV_MIGRATIONS__).
 */
import { pendingMigrations } from "./migration-plan.mjs";

/* global __QV_MIGRATIONS__ */
const MIGRATIONS = typeof __QV_MIGRATIONS__ === "undefined" ? {} : __QV_MIGRATIONS__;

let opened;

async function openNeon(url) {
  const { default: pg } = await import("pg");
  pg.types.setTypeParser(20, Number);
  const pool = new pg.Pool({ connectionString: url });
  return { query: async (text, params = []) => (await pool.query(text, params)).rows };
}

async function openPglite() {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite({ parsers: { 20: Number } });
  await db.waitReady;
  await db.exec("create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())");
  const done = (await db.query("select name from _migrations")).rows.map((row) => row.name);
  for (const { name, path } of pendingMigrations(Object.keys(MIGRATIONS), done)) {
    await db.transaction(async (tx) => {
      await tx.exec(MIGRATIONS[path]);
      await tx.query("insert into _migrations (name) values ($1)", [name]);
    });
  }
  return { query: async (text, params = []) => (await db.query(text, params)).rows };
}

/** Shared per instance. A failed open is not memoized. */
export function functionSql() {
  const url = (process.env.DATABASE_URL ?? "").trim();
  opened ??= (url ? openNeon(url) : openPglite()).catch((error) => {
    opened = undefined;
    console.error("[midnight-seal] store failed:", error instanceof Error ? error.message : error);
    throw error;
  });
  return opened;
}
