/**
 * Server wiring for the Midnight desk routes. Midnight only.
 * The database module is the app's shared store; the Midnight tables are its own.
 */
import type { MidnightDeps } from "./desk-http.mjs";

export async function midnightDeps(): Promise<MidnightDeps> {
  return {
    sql: async () => {
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      return { query: (text: string, params?: unknown[]) => sql.query(text, params as never[]) as Promise<any[]> };
    },
    submit: async (payload: string) => {
      const { previewDeploySeal } = await import("./preview-transfer.server");
      const moved = await previewDeploySeal(payload);
      return { ok: moved.ok, hash: moved.hash, detail: moved.detail, pending: moved.pending, block: moved.block, address: moved.address };
    },
  };
}
