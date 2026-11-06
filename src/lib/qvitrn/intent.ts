import { INTENT_SCHEMA, SECTORS, type Sector } from "./constants";
import { utf8 } from "./bytes";
import { isCircuit, type CircuitId } from "./circuit";

export type Intent = {
  schema: typeof INTENT_SCHEMA;
  sector: Sector;
  tool: string;
  payeeAccountId: string;
  computeUnits: number;
  rateMicroUsd: number;
  purpose: string;
  nonce: string;
  circuit: CircuitId;
  outcome: string;
};

const TOOL_RE = /^[a-z][a-z0-9_]{0,63}$/;
const PAYEE_RE = /^0\.0\.[1-9][0-9]{0,9}$/;
const NONCE_RE = /^[A-Za-z0-9_-]{8,64}$/;
const OUTCOME_RE = /^[0-9,]{7,80}$/;

function isSector(value: string): value is Sector {
  return (SECTORS as readonly string[]).includes(value);
}

export function parseIntent(input: unknown): { ok: true; intent: Intent } | { ok: false; detail: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, detail: "Intent must be an object." };
  }
  const raw = input as Record<string, unknown>;
  if (raw.schema !== INTENT_SCHEMA) return { ok: false, detail: "Wrong intent schema." };
  if (typeof raw.sector !== "string" || !isSector(raw.sector)) {
    return { ok: false, detail: "Sector is not recognized." };
  }
  if (typeof raw.tool !== "string" || !TOOL_RE.test(raw.tool)) {
    return { ok: false, detail: "Tool id is not valid." };
  }
  if (typeof raw.payeeAccountId !== "string" || !PAYEE_RE.test(raw.payeeAccountId)) {
    return { ok: false, detail: "Payee must be a Hedera account id." };
  }
  if (!Number.isSafeInteger(raw.computeUnits) || (raw.computeUnits as number) < 0) {
    return { ok: false, detail: "Compute units must be a non-negative integer." };
  }
  if (!Number.isSafeInteger(raw.rateMicroUsd) || (raw.rateMicroUsd as number) < 0) {
    return { ok: false, detail: "Rate must be an integer count of micro-USD." };
  }
  if (typeof raw.purpose !== "string") return { ok: false, detail: "Purpose must be text." };
  const purpose = raw.purpose.trim();
  if (purpose.length < 1 || purpose.length > 160) {
    return { ok: false, detail: "Purpose must be 1 to 160 characters." };
  }
  if (typeof raw.nonce !== "string" || !NONCE_RE.test(raw.nonce)) {
    return { ok: false, detail: "Nonce must be 8 to 64 letters, digits, _ or -." };
  }
  if (typeof raw.circuit !== "string" || !isCircuit(raw.circuit)) {
    return { ok: false, detail: "Circuit is not one of bell, deutsch, ghz, maxcut." };
  }
  if (typeof raw.outcome !== "string" || !OUTCOME_RE.test(raw.outcome)) {
    return { ok: false, detail: "Circuit outcome is not a probability tape." };
  }
  return {
    ok: true,
    intent: {
      schema: INTENT_SCHEMA,
      sector: raw.sector,
      tool: raw.tool,
      payeeAccountId: raw.payeeAccountId,
      computeUnits: raw.computeUnits as number,
      rateMicroUsd: raw.rateMicroUsd as number,
      purpose,
      nonce: raw.nonce,
      circuit: raw.circuit,
      outcome: raw.outcome,
    },
  };
}

export function canonicalIntentJson(intent: Intent): string {
  return JSON.stringify({
    schema: intent.schema,
    sector: intent.sector,
    tool: intent.tool,
    payeeAccountId: intent.payeeAccountId,
    computeUnits: intent.computeUnits,
    rateMicroUsd: intent.rateMicroUsd,
    purpose: intent.purpose,
    nonce: intent.nonce,
    circuit: intent.circuit,
    outcome: intent.outcome,
  });
}

export function canonicalIntentBytes(intent: Intent): Uint8Array {
  return utf8(canonicalIntentJson(intent));
}
