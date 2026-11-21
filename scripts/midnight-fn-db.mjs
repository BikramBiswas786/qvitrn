/**
 * Store for the Midnight seal function (/api/rail/midnight on Vercel).
 * DATABASE_URL wins when set: quota and nonces are shared and survive restarts.
 * Without it this returns null and desk-limit.mjs keeps them in memory in this
 * instance: per instance, empty again after a cold start. That is the same
 * scope an in-memory PGLite would give, without its ~500 MB next to the wallet
 * and prover, which already fill most of the function's 3008 MB.
 */
let opened;

async function openNeon(url) {
  const { default: pg } = await import("pg");
  pg.types.setTypeParser(20, Number);
  const pool = new pg.Pool({ connectionString: url });
  return { query: async (text, params = []) => (await pool.query(text, params)).rows };
}

/** Shared per instance. A failed open is not memoized. */
export function functionSql() {
  const url = (process.env.DATABASE_URL ?? "").trim();
  if (!url) return Promise.resolve(null);
  opened ??= openNeon(url).catch((error) => {
    opened = undefined;
    console.error("[midnight-seal] store failed:", error instanceof Error ? error.message : error);
    throw error;
  });
  return opened;
}
