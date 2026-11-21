/**
 * Build entry for the Midnight seal function (/api/rail/midnight on Vercel), bundled by
 * scripts/vercel-midnight-fn.mjs. Wiring only: the signer and the desk gate live in
 * src/seats/midnight/lib/seal-function.mjs; the store stays with the db layer in scripts/midnight-fn-db.mjs.
 */
import { midnightSealFunction } from "../src/seats/midnight/lib/seal-function.mjs";
import { functionSql } from "./midnight-fn-db.mjs";

export default midnightSealFunction({ sql: functionSql });
