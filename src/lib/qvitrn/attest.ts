export const ATTEST_SCHEMA = "q-vitrn/attest@1";

export type Attestation = {
  v: typeof ATTEST_SCHEMA;
  intent: string;
  verifier: string;
  pk: string;
  ok: true;
};

export function attestGate(
  rows: Attestation[],
  k: number,
  intent: string,
): { ok: true; count: number } | { ok: false; detail: string } {
  if (!Number.isInteger(k) || k < 1) return { ok: false, detail: "Threshold k must be at least 1." };
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.v !== ATTEST_SCHEMA || row.ok !== true || row.intent !== intent) continue;
    if (!/^0\.0\.[1-9][0-9]{0,9}$/.test(row.verifier)) continue;
    seen.add(row.verifier);
  }
  if (seen.size < k) {
    return { ok: false, detail: `Need ${k} distinct verifier attestations. Have ${seen.size}.` };
  }
  return { ok: true, count: seen.size };
}
