/** Local proof server setting. Witnesses leave the browser only when this URL is called. */

export const DEFAULT_PROOF_SERVER = "http://localhost:6300";
const KEY = "qvitrn.proofServerUrl";

/** @param {string | undefined} url */
export function isLocalProofServer(url) {
  try {
    const parsed = new URL(String(url || ""));
    return parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
  } catch {
    return false;
  }
}

export function readProofServerUrl() {
  try {
    const stored = globalThis.localStorage?.getItem(KEY) || "";
    if (isLocalProofServer(stored)) return stored;
  } catch {
    /* private mode */
  }
  return DEFAULT_PROOF_SERVER;
}

/** @param {string} url */
export function writeProofServerUrl(url) {
  const next = String(url || "").trim() || DEFAULT_PROOF_SERVER;
  if (!isLocalProofServer(next)) return readProofServerUrl();
  try {
    globalThis.localStorage?.setItem(KEY, next);
  } catch {
    /* private mode */
  }
  return next;
}
