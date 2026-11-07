import { createHash } from "node:crypto";
import { ML_DSA_65 } from "./constants";
import { FAILED_JOB, IBM_BACKEND, IBM_FEZ_BASIS, IBM_TRACKED_JOB_ID, readIbmJob, type IbmJobView } from "./ibm.server";

const TRACKED_QASM =
  "Serialized QuantumCircuit for ibm_fez. Basis is cz, rz, sx, x. Textbook h and cx were not in this payload.";

export const QPU_LIMITS = {
  mldsa65SignatureBytes: ML_DSA_65.signatureBytes,
  mldsa65PublicKeyBytes: ML_DSA_65.publicKeyBytes,
  mldsa65SecretKeyBytes: ML_DSA_65.secretKeyBytes,
  trapCircuitProvesHardware: false,
  commitRevealEliminatesFrontRunning: false,
  backend: IBM_BACKEND,
  basis: IBM_FEZ_BASIS,
} as const;

type StoredJob = {
  id: string;
  backend: string;
  qasm: string;
  status: string;
  counts: Record<string, number> | null;
  provesHardware: false;
  detail: string;
};

function recordFrom(live: IbmJobView): StoredJob {
  return {
    id: IBM_TRACKED_JOB_ID,
    backend: IBM_BACKEND,
    qasm: TRACKED_QASM,
    status: live.status,
    counts: live.counts,
    provesHardware: false,
    detail: live.detail,
  };
}

async function writeBlob(row: StoredJob): Promise<string | null> {
  try {
    const { getStore } = await import("@netlify/blobs");
    const store = getStore("qpu-jobs");
    await store.setJSON(row.id, row);
    const saved = await store.get(row.id, { type: "json" });
    if (!saved || typeof saved !== "object") return "blob write did not read back";
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : "blob store unavailable";
  }
}

async function writeSql(row: StoredJob): Promise<string | null> {
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await sql`
      insert into qpu_jobs (id, backend, qasm, status, counts_json, proves_hardware, detail)
      values (
        ${row.id},
        ${row.backend},
        ${row.qasm},
        ${row.status},
        ${row.counts ? JSON.stringify(row.counts) : null},
        false,
        ${row.detail}
      )
      on conflict (id) do update
      set status = excluded.status,
          counts_json = excluded.counts_json,
          proves_hardware = false,
          detail = excluded.detail,
          updated_at = now()
    `;
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : "sql store unavailable";
  }
}

const STAGE3_BINDING_TEXT =
  '{"backend":"ibm_fez","circuitHash":"6e3dc155242c3c0225640ba2fd1610f9da024c325a878cab4f96d74713865ba496fdc4bc5818c83fd799233879908c81","counts":{"00":53,"10":2,"11":45},"ibmFinishedAt":"2026-11-07T14:40:12.281828","jobId":"dbnipo0ou4as73b4ll9g","shots":100}\n';

const STAGE3_SEQUENCE_29 =
  "085761513697908cf9298f0e6e53d3024209c6c619b13642afe1a9fcadadd5197f76c3b34d0f2cdcf1ca345fe8f252d6";

function publishedBinding() {
  const sha384 = createHash("sha384").update(STAGE3_BINDING_TEXT).digest("hex");
  return {
    sequence: 29,
    priorSequence: 28,
    provesHardware: false as const,
    sha384,
    matchesSequence29: sha384 === STAGE3_SEQUENCE_29,
    binding: JSON.parse(STAGE3_BINDING_TEXT) as {
      backend: string;
      circuitHash: string;
      counts: Record<string, number>;
      ibmFinishedAt: string;
      jobId: string;
      shots: number;
    },
    source: "Bundled copy of public/papers/stage3-binding.json. Not a live poll and not a hardware proof.",
  };
}

export async function refreshStoredJob() {
  const live = await readIbmJob();
  const row = recordFrom(live);
  const blobError = await writeBlob(row);
  const sqlError = blobError ? await writeSql(row) : null;
  const durable = blobError
    ? sqlError
      ? "Neither Blobs nor the database kept this row. The job id is still the one already submitted."
      : "Stored in qpu_jobs. A database restart keeps it only when DATABASE_URL is set."
    : "Stored in Netlify Blobs under qpu-jobs.";
  return {
    ok: true,
    stored: row,
    live,
    failed: FAILED_JOB,
    limits: QPU_LIMITS,
    published: publishedBinding(),
    durable,
  };
}
