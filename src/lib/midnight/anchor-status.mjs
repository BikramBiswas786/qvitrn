/**
 * Classify a Midnight desk seal result. No network. A missing receipt is not a success.
 * @param {{ ok?: boolean, tx?: string, pending?: boolean, unresolved?: boolean, replay?: boolean, status?: number, detail?: string }} result
 */
export function classifyAnchorResult(result) {
  if (result?.ok && result.tx) return "confirmed";
  if (result?.unresolved || result?.pending) return "outcome-unknown";
  if (result?.status === 0) return "failed-before-submit";
  const status = Number(result?.status || 0);
  if (status === 409) return "outcome-unknown";
  if (status === 502 || status === 503) return "outcome-unknown";
  if (status >= 400 && status < 500) return "failed-before-submit";
  return "outcome-unknown";
}
