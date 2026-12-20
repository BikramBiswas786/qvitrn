/**
 * Preview OAuth defaults (server-only — NEVER import from the client).
 *
 * Provide `GROK_AUTH_ISSUER`, `GROK_AUTH_CLIENT_ID`, and
 * `GROK_AUTH_CLIENT_SECRET` via environment variables when enabling
 * federated OAuth sign-in. No static preview credentials are shipped
 * in this public repository.
 */
export const PREVIEW_CLIENT_ID = "";
export const PREVIEW_CLIENT_SECRET = "";

/** Default OAuth issuer when `GROK_AUTH_ISSUER` is not set. */
export const GROK_ISSUER_DEFAULT = "";

/** Host patterns allowed for dynamic preview callback origins. */
export const PREVIEW_ALLOWED_HOSTS: readonly string[] = [];
