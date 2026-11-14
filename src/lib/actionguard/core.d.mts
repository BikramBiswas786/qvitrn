export type Decision = { decision: string; ruleIds: string[]; reasons: string[] };

export type GuardAction = {
  id: string;
  repository: string;
  branch: string;
  baseCommit: string;
  paths: string[];
  patch: string;
  patchDigest: string;
  diffBytes: number;
  state: string;
  decision: Decision;
  approval: { approverId: string } | null;
  check: { id: string; result: string; patchDigest: string; runner?: string } | null;
  providerRef: string | null;
  observedDigest: string | null;
  recovery: { classification: string; state: string; detail: string; providerRef?: string };
  frost?: unknown;
  pq?: unknown;
};

export type Desk = {
  trust: Trust;
  banner: string;
  tenant: string;
  now: string;
  kill: boolean;
  identityUp: boolean;
  policyUp: boolean;
  providerUp: boolean;
  signerUp: boolean;
  policy: {
    id: string;
    version: number;
    digest: string;
    maintainerId: string;
    repositories: string[];
    branches: string[];
    maxDiffBytes: number;
  };
  agent: { id: string; sponsorId: string; revoked: boolean };
  actions: GuardAction[];
  events: { id: string; actionId: string; kind: string; detail: string; at: string }[];
  prs: { id: string; actionId: string; state: string; patchDigest: string }[];
  selectedId: string | null;
};

export type Command =
  | { type: "propose"; proposal: Record<string, unknown> }
  | { type: "approve"; actionId: string; approverId: string }
  | { type: "check"; actionId: string; check?: { id: string; patchDigest: string; result: string; runner: string } }
  | { type: "quorum"; actionId: string }
  | { type: "stage"; actionId: string }
  | { type: "recover"; actionId: string }
  | { type: "retarget"; actionId: string; patch?: string; baseCommit?: string; baseMoved?: boolean }
  | { type: "kill"; on?: boolean }
  | { type: "outage"; service: "identityUp" | "policyUp" | "providerUp" | "signerUp"; up: boolean }
  | { type: "tick"; now: string };

export type DispatchResult = {
  ok?: boolean;
  state?: string;
  detail?: string;
  duplicate?: boolean;
  actionId?: string;
};

export function seedDesk(): Desk;
export function dispatch(desk: Desk, command: Command): { desk: Desk; result: DispatchResult };
export function packageForAction(desk: Desk, actionId: string): Record<string, unknown> | null;
export type Trust = { root: Record<string, unknown>; ownerFingerprint: string };
export function verifyPackage(pack: Record<string, unknown>, trust?: Trust | null): {
  checks: Record<string, boolean>;
  limits: string[];
  note: string;
};
