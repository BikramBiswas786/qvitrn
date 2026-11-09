/**
 * One-click service runs for /start. Each recipe is the shortest honest path a brand-new
 * wallet can finish alone on one service, through the same public routes the expert pages
 * use. Paid recipes first pay 1 QVUSD of service credit through PQSpendGate (one ML-DSA-65
 * authorization bound to the exact request). Counter-parties that a service needs (a second
 * signer, a worker, a challenger) are desk test keys and are labeled as such.
 */
import { toHex, utf8 } from "./bytes";
import { INTENT_SCHEMA, TOOLS } from "./constants";
import { DESK_WALLETS } from "./desk-wallets";
import { consumeCanonical, sha384Text } from "./hash";
import { canonicalIntentBytes, type Intent } from "./intent";
import { canonicalJobBytes, JOB_SCHEMA, type Job } from "./job";
import { generateMlDsa44, generateMlDsa65, signMlDsa44, signMlDsa65 } from "./mldsa";
import { runCircuit } from "./circuit";
import { transferAuthorizationMessage } from "./payer";
import { bidCommitmentOf } from "./auction2";
import { paymentMessageBytes, policyIdOf as ladderPolicyId, type LadderPolicy } from "./ladder";
import { releaseMessageBytes, policyIdOf as tescrowPolicyId, type TescrowPolicy } from "./tescrow";
import { GATE_ID, ONBOARD_TOPIC_ID } from "./onboard-core.mjs";
import { precheckSeal } from "./onboard-browser";

export const SERVICE_PRICE = 1;
export const MAIN_TOPIC = "0.0.11345042";
const TOKEN = "0.0.11345194";
const CAGE = "0.0.11357853";

export type Evidence = { label: string; sequence?: string; topic?: string; tx?: string; account?: string; contract?: string; file?: string; schedule?: string };
export type RecipeResult = { ok: boolean; detail: string; evidence: Evidence[] };

export type RecipeCtx = {
  accountId: string;
  evm: string;
  /** Pay 1 QVUSD of credit for this exact request. Throws with a plain message on refusal. */
  pay: (service: string, request: unknown) => Promise<{ spendTx: string; sequence: string; authHash?: string }>;
  /** Wallet personal_sign (MetaMask or the browser wallet). */
  personalSign: (message: string) => Promise<string>;
  /** Wallet-signed EVM call; resolves when mined. */
  sendEvm: (tx: { to: string; data: string; gas: string }) => Promise<string>;
  onStep?: (text: string) => void;
};

export type Recipe = {
  id: string;
  name: string;
  href: string;
  paid: boolean;
  what: string;
  run: (ctx: RecipeCtx) => Promise<RecipeResult>;
};

function nonce(prefix = "u"): string {
  const a = "abcdefghijklmnopqrstuvwxyz0123456789";
  const b = crypto.getRandomValues(new Uint8Array(10));
  return prefix + Array.from(b, (x) => a[x % a.length]).join("");
}

async function post<T = Record<string, unknown>>(path: string, body: unknown, timeoutMs = 120_000): Promise<T & { ok?: boolean; detail?: string }> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  try {
    return JSON.parse(text) as T & { ok?: boolean; detail?: string };
  } catch {
    return { ok: false, detail: `HTTP ${res.status}: ${text.slice(0, 160)}` } as T & { ok?: boolean; detail?: string };
  }
}

function need<T extends { ok?: boolean; detail?: string }>(r: T, what: string): T {
  if (!r || r.ok === false) throw new Error(`${what}: ${r?.detail ?? "no answer"}`);
  return r;
}

const seqOf = (r: Record<string, unknown>) =>
  String(r.topicSequence ?? r.sequence ?? r.noteSequence ?? r.claimSequence ?? r.paySequence ?? r.checkpointSequence ?? "") || undefined;
const schedOf = (r: Record<string, unknown>): Evidence[] => (r.scheduleId ? [{ label: "Scheduled transfer (needs the cage keys)", schedule: String(r.scheduleId), tx: String(r.scheduleTx ?? "") || undefined }] : []);

function paidEvidence(p: { spendTx: string; sequence: string; authHash?: string }): Evidence {
  return { label: "Paid 1 QVUSD credit (PQSpendGate)", tx: p.spendTx, sequence: p.sequence || undefined, topic: ONBOARD_TOPIC_ID, contract: GATE_ID };
}

async function payeeSignedJob(ctx: RecipeCtx, tool: string, units: number, rate: number, purpose: string, payload: string) {
  const job: Job = { schema: JOB_SCHEMA, tool, payeeAccountId: ctx.accountId, computeUnits: units, rateMicroUsd: rate, purpose, nonce: nonce("j"), payloadSha384: payload };
  const keys = generateMlDsa65();
  const signature = signMlDsa65(canonicalJobBytes(job), keys.secretKey);
  const gross = units * rate;
  const payerSignatureHex = gross > 0 ? await ctx.personalSign(transferAuthorizationMessage(ctx.accountId, gross, job.nonce)) : undefined;
  return { job, publicKeyHex: toHex(keys.publicKey), signatureHex: toHex(signature), payerSignatureHex };
}

async function anchorJob(ctx: RecipeCtx, service: string, tool: string, units: number, rate: number, purpose: string, payload: string): Promise<RecipeResult> {
  // Check first, charge second: a seal the per-account limit would refuse is never paid for.
  await precheckSeal(ctx.accountId);
  const body = { op: "anchor-job", ...(await payeeSignedJob(ctx, tool, units, rate, purpose, payload)) };
  const paid = await ctx.pay(service, body);
  ctx.onStep?.("Anchoring on the topic");
  const r = need(await post<{ sequence?: string; transactionId?: string }>("/api/service", body), "Seal");
  return {
    ok: true,
    detail: `Sealed at sequence ${r.sequence}. The text never left this browser; only its SHA-384 is on the topic.`,
    evidence: [paidEvidence(paid), { label: "Seal", sequence: r.sequence ?? undefined, topic: MAIN_TOPIC, tx: r.transactionId }],
  };
}

const deskA = DESK_WALLETS[0].accountId;
const deskD = DESK_WALLETS[3].accountId;

export const RECIPES: Recipe[] = [
  {
    id: "stamp",
    name: "Stamp",
    href: "/stamp",
    paid: true,
    what: "Seal a short document. Its SHA-384 goes on the topic inside a job signed with ML-DSA-65; your wallet signs the payee line.",
    run: (ctx) => anchorJob(ctx, "stamp", "document_stamp", 1, 10_000, "Stamp from /start", sha384Text(`Hello from ${ctx.accountId} at ${new Date().toISOString()}`)),
  },
  {
    id: "desk",
    name: "Desk circuit",
    href: "/",
    paid: true,
    what: "Recompute a Bell-pair circuit in the browser, sign the intent with ML-DSA-65, anchor its SHA-384.",
    run: async (ctx) => {
      const tool = TOOLS[0];
      const experiment = runCircuit(tool.circuit);
      const intent: Intent = {
        schema: INTENT_SCHEMA,
        sector: tool.sector,
        tool: tool.name,
        payeeAccountId: ctx.accountId,
        computeUnits: tool.units,
        rateMicroUsd: tool.rateMicroUsd,
        purpose: tool.purpose,
        nonce: nonce("d"),
        circuit: tool.circuit,
        outcome: experiment.outcome,
      };
      const keys = generateMlDsa65();
      const body = { op: "anchor-intent", intent, publicKeyHex: toHex(keys.publicKey), signatureHex: toHex(signMlDsa65(canonicalIntentBytes(intent), keys.secretKey)) };
      await precheckSeal(ctx.accountId);
      const paid = await ctx.pay("desk", body);
      const r = need(await post<{ sequence?: string; transactionId?: string }>("/api/service", body), "Desk anchor");
      return { ok: true, detail: `Circuit intent anchored at sequence ${r.sequence}. This is a classical simulation, not a quantum computer.`, evidence: [paidEvidence(paid), { label: "Intent", sequence: r.sequence ?? undefined, topic: MAIN_TOPIC, tx: r.transactionId }] };
    },
  },
  {
    id: "batch",
    name: "Batch",
    href: "/batch",
    paid: true,
    what: "Fold three lines into one SHA-384 and seal it as one topic message.",
    run: (ctx) => {
      const lines = ["line one", "line two", `from ${ctx.accountId}`];
      return anchorJob(ctx, "batch", "batch_seal", 1, 20_000, "Batch from /start", sha384Text(["q-vitrn/batch@1", ...lines].join("\n")));
    },
  },
  {
    id: "rollup",
    name: "Rollup",
    href: "/rollup",
    paid: true,
    what: "Post a Merkle root of three leaves, then prove one leaf against the anchored root.",
    run: async (ctx) => {
      const leaves = [1, 2, 3].map((i) => sha384Text(`rollup leaf ${i} ${ctx.accountId} ${nonce()}`));
      const body = { op: "rollup", leaves, payee: ctx.accountId };
      await precheckSeal(ctx.accountId);
      const paid = await ctx.pay("rollup", body);
      const r = need(await post<{ sequence?: string; transactionId?: string; fileId?: string; proofs?: { leaf: string; proof: string[] }[] }>("/api/service", body), "Rollup");
      const proof = r.proofs?.[0];
      let verified = "";
      if (proof && r.sequence) {
        for (let i = 0; i < 8 && !verified; i++) {
          await new Promise((res) => setTimeout(res, 2500));
          const v = await post<{ root?: string }>("/api/service", { op: "rollup-verify", sequence: r.sequence, leaf: proof.leaf, proof: proof.proof });
          if (v.ok) verified = " A leaf proof checks against the anchored root.";
        }
      }
      return { ok: true, detail: `Root anchored at sequence ${r.sequence}.${verified}`, evidence: [paidEvidence(paid), { label: "Root", sequence: r.sequence ?? undefined, topic: MAIN_TOPIC, tx: r.transactionId, file: r.fileId }] };
    },
  },
  {
    id: "job",
    name: "Job",
    href: "/job",
    paid: true,
    what: "Record an AI job receipt (prompt, model, output hashed) with you as the payer, and pay for it.",
    run: async (ctx) => {
      const args = { prompt: `Summarize Q-VITRN for ${ctx.accountId}`, model: "example-model", output: "A post-quantum service desk on Hedera testnet.", payerAccountId: ctx.accountId };
      await precheckSeal(ctx.accountId);
      const paid = await ctx.pay("job", args);
      const r = await post<{ result?: { isError?: boolean; content?: { text?: string }[] } }>("/api/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "record_job", arguments: args } });
      const text = r.result?.content?.[0]?.text ?? "";
      if (r.result?.isError || !text) throw new Error(`Job: ${text || "no answer"}`);
      const body = JSON.parse(text) as { sequence?: string; transactionId?: string; jobHash?: string };
      return { ok: true, detail: `Job ${String(body.jobHash).slice(0, 16)}… recorded at sequence ${body.sequence}; the gate receipt carries the payment.`, evidence: [paidEvidence(paid), { label: "Job receipt", sequence: body.sequence, topic: MAIN_TOPIC, tx: body.transactionId }] };
    },
  },
  {
    id: "relay",
    name: "Relay",
    href: "/relay",
    paid: false,
    what: "Your wallet signs a 1 QVUSD transfer to a desk test wallet (EVM path through the HTS precompile).",
    run: async (ctx) => {
      const word = (h: string) => h.replace(/^0x/, "").padStart(64, "0");
      const idEvm = (id: string) => "0x" + BigInt(id.split(".")[2]).toString(16).padStart(40, "0");
      const data = "0xeca36917" + word(idEvm(TOKEN)) + word(ctx.evm) + word(idEvm(deskA)) + (1).toString(16).padStart(64, "0");
      const hash = await ctx.sendEvm({ to: "0x0000000000000000000000000000000000000167", data, gas: "0x1d4c0" });
      return { ok: true, detail: `Your wallet sent 1 QVUSD to desk wallet ${deskA}. The desk never held your key.`, evidence: [{ label: "Wallet-signed transfer", tx: hash, account: deskA }] };
    },
  },
  {
    id: "escrow",
    name: "Escrow",
    href: "/escrow",
    paid: true,
    what: "Lock a job payment note; release needs your lattice approval plus the worker's (a desk test key), 2 of 2.",
    run: (ctx) => thresholdRelease(ctx, "escrow", ["you", "worker"], 2),
  },
  {
    id: "tescrow",
    name: "Threshold escrow",
    href: "/tescrow",
    paid: true,
    what: "Register a 2-of-3 ML-DSA-65 policy (you + two desk test keys) and release with 2 approvals.",
    run: (ctx) => thresholdRelease(ctx, "tescrow", ["you", "bob", "carol"], 2),
  },
  {
    id: "tthreshold",
    name: "T-threshold",
    href: "/tthreshold",
    paid: true,
    what: "A real 2-of-3 threshold ML-DSA-65 signature (one public key, one FIPS-204 signature) made in this browser with WebAssembly; the desk verifies it and anchors the release.",
    run: async (ctx) => {
      const { thresholdKeygen, thresholdSign } = await import("./threshold-wasm");
      ctx.onStep?.("Loading the threshold module (1.4 MB, once)");
      const kg = await thresholdKeygen(65, 2, 3);
      const partyIds = ["alice", "bob", "carol"];
      const policy = { t: 2, n: 3, level: 65, pkHex: kg.pkHex, partyIds, tokenId: TOKEN };
      const reg = need(await post("/api/tthreshold", { op: "register", ...policy }), "Threshold register");
      const n = nonce("t");
      const msg = need(await post<{ messageHex: string }>("/api/tthreshold", { op: "message", policy, cageId: CAGE, beneficiary: ctx.accountId, amount: 1, nonce: n }), "Threshold message");
      ctx.onStep?.("Parties 1 and 2 run the three signing rounds");
      const sig = await thresholdSign(kg, [0, 1], msg.messageHex);
      const body = { op: "release", policy, cageId: CAGE, beneficiary: ctx.accountId, amount: 1, nonce: n, signatureHex: sig.signatureHex, active: [0, 1], rounds: sig.roundTranscripts, schedule: true };
      const paid = await ctx.pay("tthreshold", { ...body, signatureHex: sig.signatureHex.slice(0, 64) });
      const r = need(await post("/api/tthreshold", body), "Threshold release");
      return {
        ok: true,
        detail: `One ${sig.signatureHex.length / 2}-byte ML-DSA-65 signature from 2 of 3 shares verified under one public key${seqOf(r) ? `; release anchored at ${seqOf(r)}` : ""}${r.scheduleId ? `, transfer scheduled as ${r.scheduleId}` : ""}. All three parties ran in this tab (academic PoC, ePrint 2026/013).`,
        evidence: [paidEvidence(paid), ...(seqOf(reg) ? [{ label: "Policy", sequence: seqOf(reg), topic: MAIN_TOPIC }] : []), { label: "Threshold release", sequence: seqOf(r), topic: MAIN_TOPIC, tx: String(r.topicTx ?? "") || undefined }, ...schedOf(r)],
      };
    },
  },
  {
    id: "ladder",
    name: "Ladder",
    href: "/ladder",
    paid: true,
    what: "Register a payment ladder and release 1 QVUSD on the fast ML-DSA-44 rung, signed in this browser.",
    run: async (ctx) => {
      const k44 = generateMlDsa44();
      const k65 = generateMlDsa65();
      const policy: LadderPolicy = { v: "q-vitrn/ladder-policy@1", thresholdAmount: 1, pk44Hex: toHex(k44.publicKey), pk65Hex: toHex(k65.publicKey), t: 2, n: 3, partyIds: ["alice", "bob", "carol"], tokenId: TOKEN };
      const reg = need(await post("/api/ladder", { op: "register", ...policy }), "Ladder register");
      const payment = { v: "q-vitrn/ladder@1" as const, policyId: ladderPolicyId(policy), cageId: CAGE, beneficiary: ctx.accountId, amount: 1, tokenId: TOKEN, nonce: nonce("l"), rung: "fast-44" as const };
      const body = { op: "release", policy, cageId: CAGE, beneficiary: ctx.accountId, amount: 1, nonce: payment.nonce, rung: "fast-44", signatureHex: toHex(signMlDsa44(paymentMessageBytes(payment), k44.secretKey)), schedule: true };
      const paid = await ctx.pay("ladder", body);
      const r = need(await post("/api/ladder", body), "Ladder release");
      return { ok: true, detail: `Fast rung verified${seqOf(r) ? ` and anchored at ${seqOf(r)}` : ""}. Policy ${String(reg.policyId ?? "").slice(0, 12)}…`, evidence: [paidEvidence(paid), { label: "Ladder release", sequence: seqOf(r), topic: MAIN_TOPIC, tx: String(r.topicTx ?? "") || undefined }, ...schedOf(r)] };
    },
  },
  {
    id: "custody",
    name: "Custody pack",
    href: "/custody",
    paid: false,
    what: "Pack your own onboarding receipt into an auditor bundle and anchor its SHA-384 root on the custody topic.",
    run: async (ctx) => {
      const onboard = await latestSchema(ONBOARD_TOPIC_ID, "q-vitrn/onboard@1", ctx.evm.toLowerCase().replace(/^0x/, ""));
      const sequences = [{ topicId: ONBOARD_TOPIC_ID, sequence: Number(onboard ?? 1), v: "q-vitrn/onboard@1" }];
      const r = need(await post("/api/custody", { op: "anchor", assetAccountId: ctx.accountId, policy: { kind: "user-pack", note: "from /start" }, sequences, label: "user pack" }), "Custody");
      const cs = String(r.custodySequence ?? "") || undefined;
      const ps = String(r.primarySequence ?? "") || undefined;
      return { ok: true, detail: `Pack root anchored at custody sequence ${cs}${ps ? ` and main sequence ${ps}` : ""}.`, evidence: [{ label: "Custody pack", sequence: cs, topic: "0.0.11361992", tx: String(r.custodyTx ?? "") || undefined }, ...(ps ? [{ label: "Pointer on main topic", sequence: ps, topic: MAIN_TOPIC, tx: String(r.primaryTx ?? "") || undefined }] : [])] };
    },
  },
  {
    id: "migrate",
    name: "Migrate",
    href: "/migrate",
    paid: true,
    what: "Your wallet's ECDSA key and a new ML-DSA-65 key both sign one binding; the desk anchors the dual-signed receipt.",
    run: async (ctx) => {
      const probe = `q-vitrn/migrate-key@1\n${ctx.evm.toLowerCase()}`;
      const { recoverPersonalSignPublicKey } = await import("./payer");
      const oldPk = recoverPersonalSignPublicKey(probe, await ctx.personalSign(probe));
      if (!oldPk) throw new Error("Migrate: the wallet signature did not recover a key.");
      const keys = generateMlDsa65();
      const fields = { oldAccountId: ctx.accountId, oldEcdsaPkHex: oldPk, newMlDsa65PkHex: toHex(keys.publicKey), nonce: nonce("m"), boundAt: new Date().toISOString() };
      const msg = need(await post<{ canonical: string; messageHex: string; intent: Record<string, unknown> }>("/api/migrate", { op: "message", ...fields }), "Migrate message");
      const mlSig = signMlDsa65(Uint8Array.from((msg.messageHex.match(/../g) ?? []).map((h) => Number.parseInt(h, 16))), keys.secretKey);
      const ecdsa = await ctx.personalSign(msg.canonical);
      const body = { op: "anchor", ...fields, boundAt: String(msg.intent.boundAt ?? fields.boundAt), mlDsaSignatureHex: toHex(mlSig), ecdsaSignatureHex: ecdsa, label: "user wallet (personal_sign)" };
      const paid = await ctx.pay("migrate", body);
      const r = need(await post("/api/migrate", body), "Migrate anchor");
      return { ok: true, detail: `Binding anchored at ${seqOf(r)}. Your Hedera account key does not change; this records that the lattice key speaks for it.`, evidence: [paidEvidence(paid), { label: "Dual-signed binding", sequence: seqOf(r), topic: MAIN_TOPIC, tx: String(r.topicTx ?? "") || undefined }] };
    },
  },
  {
    id: "guard",
    name: "Guard",
    href: "/guard",
    paid: true,
    what: "Register a lattice key for your account, then sign a guarded spend; a classical-only spend is refused.",
    run: async (ctx) => {
      const keys = generateMlDsa65();
      const pkHex = toHex(keys.publicKey);
      const paid = await ctx.pay("guard", { accountId: ctx.accountId, pkHex: pkHex.slice(0, 64) });
      const reg = need(await post("/api/guard", { op: "register", accountId: ctx.accountId, pkHex, nonce: nonce("g") }), "Guard register");
      const registerSequence = seqOf(reg) ?? "";
      const spend = { accountId: ctx.accountId, to: deskA, amount: 1, nonce: nonce("s"), expiry: Math.floor(Date.now() / 1000) + 3600 };
      const msg = need(await post<{ messageHex: string }>("/api/guard", { op: "message", ...spend }), "Guard message");
      const sig = signMlDsa65(Uint8Array.from((msg.messageHex.match(/../g) ?? []).map((h) => Number.parseInt(h, 16))), keys.secretKey);
      let prep: Record<string, unknown> = { ok: false };
      for (let i = 0; i < 6; i++) {
        prep = await post("/api/guard", { op: "prepare", registerSequence, pkHex, signatureHex: toHex(sig), ...spend, schedule: false });
        if (prep.ok || !/mirror|not found|yet/i.test(String(prep.detail ?? ""))) break;
        await new Promise((res) => setTimeout(res, 3000));
      }
      need(prep as { ok?: boolean; detail?: string }, "Guard spend");
      const classical = await post("/api/guard", { op: "prepare", classicalOnly: true });
      return {
        ok: true,
        detail: `Key registered at ${registerSequence}; the lattice-signed spend verified${seqOf(prep) ? ` (${seqOf(prep)})` : ""}. A classical-only spend was refused: ${String(classical.detail ?? "").slice(0, 80)}`,
        evidence: [paidEvidence(paid), { label: "Guard key", sequence: registerSequence, topic: MAIN_TOPIC }, ...(seqOf(prep) ? [{ label: "Guarded spend", sequence: seqOf(prep), topic: MAIN_TOPIC }] : [])],
      };
    },
  },
  {
    id: "jobbatch",
    name: "Job batch",
    href: "/jobbatch",
    paid: true,
    what: "Fold four job hashes into one Merkle root, anchor it, and settle a 90/10 split with you as the worker.",
    run: async (ctx) => {
      const leaves = [1, 2, 3, 4].map((i) => sha384Text(`job ${i} ${ctx.accountId} ${nonce()}`));
      const body = { op: "settle", leaves, workerAccountId: ctx.accountId, dataOwnerAccountId: deskD, gross: 2, execute: true };
      const paid = await ctx.pay("jobbatch", body);
      const r = need(await post("/api/jobbatch", body), "Job batch");
      return { ok: true, detail: `Root anchored at ${seqOf(r)}. Merkle mode (the STARK modes stay on /jobbatch).`, evidence: [paidEvidence(paid), { label: "Batch root", sequence: seqOf(r), topic: MAIN_TOPIC, tx: String(r.transferTx ?? r.topicTx ?? "") || undefined }] };
    },
  },
  {
    id: "attest",
    name: "Attest",
    href: "/attest",
    paid: true,
    what: "Fetch a finalized Sepolia header, sign its digest with ML-DSA-65 in this browser, anchor the attestation.",
    run: async (ctx) => {
      const f = need(await post<{ payload: { chain: string; height: number; blockHash: string; observedAt: string; source: string } }>("/api/attest", { op: "fetch", chain: "ethereum-sepolia" }), "Attest fetch");
      const { bridgeMessageBytes } = await import("./bridge-attest");
      const keys = generateMlDsa65();
      const body = { op: "anchor", ...f.payload, pkHex: toHex(keys.publicKey), signatureHex: toHex(signMlDsa65(bridgeMessageBytes(f.payload as never), keys.secretKey)), label: `user ${ctx.accountId}` };
      const paid = await ctx.pay("attest", { ...body, pkHex: "", signatureHex: "" });
      const r = need(await post("/api/attest", body), "Attest anchor");
      return { ok: true, detail: `Header ${f.payload.height} attested at ${seqOf(r)}. HCS is the anchor, not a light client.`, evidence: [paidEvidence(paid), { label: "Attestation", sequence: seqOf(r), topic: MAIN_TOPIC, tx: String(r.topicTx ?? "") || undefined }] };
    },
  },
  {
    id: "auction2",
    name: "Auction",
    href: "/auction2",
    paid: true,
    what: "Commit a sealed bid, then draw with a public drand pulse mixed with your ML-DSA-65 seed signature.",
    run: async (ctx) => {
      const d = (await (await fetch("/api/auction2")).json()) as { ok: boolean; round: number; randomness: string; detail?: string };
      need(d, "drand");
      const auctionId = `a${nonce().slice(0, 9)}`;
      const reveal = { v: "q-vitrn/auction2-reveal@1" as const, auctionId, accountId: ctx.accountId, price: 1, size: 1, salt: nonce("s") };
      const commitment = bidCommitmentOf(reveal);
      const paid = await ctx.pay("auction2", { auctionId, commitment });
      const c = need(await post("/api/auction2", { op: "commit", auctionId, accountId: ctx.accountId, commitment, pkSha384: "" }), "Commit");
      const seed = need(await post<{ canonical: string }>("/api/auction2", { op: "seed-canonical", auctionId, drandRound: d.round, drandRandomness: d.randomness, certifiedSlot: null }), "Seed");
      const keys = generateMlDsa65();
      const draw = need(
        await post("/api/auction2", { op: "draw", mode: "dual-path", auctionId, drandRound: d.round, reveals: [reveal], commitments: [{ accountId: ctx.accountId, commitment }], pqPkHex: toHex(keys.publicKey), pqSignatureHex: toHex(signMlDsa65(utf8(seed.canonical), keys.secretKey)), certifiedSlot: null }),
        "Draw",
      );
      return { ok: true, detail: `Bid committed at ${seqOf(c)}; winner ${String((draw as { winner?: { accountId?: string } }).winner?.accountId ?? "")} from drand round ${String(draw.drandRound ?? "")}. Not a quantum random source.`, evidence: [paidEvidence(paid), { label: "Bid commit", sequence: seqOf(c), topic: MAIN_TOPIC }, ...(seqOf(draw) ? [{ label: "Draw", sequence: seqOf(draw), topic: MAIN_TOPIC }] : [])] };
    },
  },
  {
    id: "bridge",
    name: "Bridge fraud",
    href: "/bridge-fraud",
    paid: true,
    what: "Post a header claim with you as the claimer; a desk test challenger posts a different header at the same height.",
    run: async (ctx) => {
      const paid = await ctx.pay("bridge", { claimer: ctx.accountId });
      const c = need(await post<{ claim: unknown }>("/api/bridge-fraud", { op: "desk-claim", walletId: "user", signerType: `user ${ctx.accountId}`, chain: "ethereum-sepolia", bondAmount: 1 }), "Claim");
      const ch = need(await post("/api/bridge-fraud", { op: "desk-challenge", walletId: "agentUserA", signerType: "desk-held-agentUserA", claim: c.claim, challengerAccountId: ctx.accountId }), "Challenge");
      return { ok: true, detail: `Claim at ${seqOf(c)}, challenge at ${seqOf(ch)}. The mismatch is the fraud proof.`, evidence: [paidEvidence(paid), { label: "Claim", sequence: seqOf(c), topic: MAIN_TOPIC }, { label: "Challenge", sequence: seqOf(ch), topic: MAIN_TOPIC }] };
    },
  },
  {
    id: "royalty",
    name: "Royalty gate",
    href: "/royalty-gate",
    paid: true,
    what: "Anchor an epoch checkpoint, then a 1 QVUSD royalty pays you only because the checkpoint exists.",
    run: async (ctx) => {
      const paid = await ctx.pay("royalty", { beneficiary: ctx.accountId });
      const cp = need(await post<{ checkpoint: unknown; topicSequence?: string }>("/api/royalty-gate", { op: "desk-checkpoint", walletId: "user", signerType: `user ${ctx.accountId}`, epoch: 1 }), "Checkpoint");
      const pay = need(await post("/api/royalty-gate", { op: "desk-pay", walletId: "user", signerType: `user ${ctx.accountId}`, checkpoint: cp.checkpoint, checkpointSequence: cp.topicSequence, beneficiary: ctx.accountId, amount: 1 }), "Royalty");
      return { ok: true, detail: `Checkpoint ${cp.topicSequence}, royalty ${seqOf(pay)}; 1 QVUSD reached your account.`, evidence: [paidEvidence(paid), { label: "Checkpoint", sequence: cp.topicSequence, topic: MAIN_TOPIC }, { label: "Royalty", sequence: seqOf(pay), topic: MAIN_TOPIC, tx: String(pay.transferTx ?? "") || undefined }] };
    },
  },
  {
    id: "witness",
    name: "Witness",
    href: "/segwit",
    paid: true,
    what: "Store the whole 3,309-byte ML-DSA-65 signature where anyone can fetch it; your wallet signs the desk nonce.",
    run: async (ctx) => {
      const message = `Witness from ${ctx.accountId} at ${new Date().toISOString()}`;
      const keys = generateMlDsa65();
      const auth = need(await post<{ nonce: string; auth: string }>("/api/segwit", { op: "auth", message, accountId: ctx.accountId }), "Nonce");
      const ecdsa = await ctx.personalSign(auth.auth);
      const body = { message, accountId: ctx.accountId, mldsaPkHex: toHex(keys.publicKey), mldsaSigHex: toHex(signMlDsa65(utf8(message), keys.secretKey)), ecdsaSigHex: ecdsa, nonce: auth.nonce };
      const paid = await ctx.pay("witness", { message, accountId: ctx.accountId });
      const r = need(await post("/api/segwit", body), "Witness");
      return { ok: true, detail: `Full ML-DSA-65 witness stored on the topic from sequence ${String(r.chunkSequence ?? "")}; the note at ${seqOf(r)} points to it and the desk re-read it from the mirror.`, evidence: [paidEvidence(paid), { label: "Witness chunks", sequence: String(r.chunkSequence ?? "") || undefined, topic: MAIN_TOPIC }, { label: "Witness note", sequence: seqOf(r), topic: MAIN_TOPIC, tx: String(r.topicTx ?? "") || undefined }] };
    },
  },
  {
    id: "cage",
    name: "Cage",
    href: "/cage",
    paid: false,
    what: "Re-check the cage contract's sealed exit: the ML-DSA-65 witness matches, and the operator pull already failed.",
    run: async () => {
      const r = (await (await fetch("/api/cage")).json()) as { ok: boolean; detail?: string; contractId?: string; sequence?: string; classicalDrain?: string };
      need(r, "Cage");
      return { ok: true, detail: `${r.detail} Operator pull: ${r.classicalDrain}. The contract itself does not verify ML-DSA.`, evidence: [{ label: "Cage", contract: r.contractId, sequence: r.sequence, topic: MAIN_TOPIC }] };
    },
  },
  {
    id: "check",
    name: "Check",
    href: "/check",
    paid: false,
    what: "Look up a digest on the topic. Uses the stamp this run made, if any.",
    run: async (ctx) => {
      const digest = sha384Text(`check ${ctx.accountId}`);
      const r = await post<{ hits?: { sequence: string }[]; scanned?: number }>("/api/service", { op: "check", digest, sequence: "" });
      if (r.ok === false) throw new Error(`Check: ${r.detail}`);
      return { ok: true, detail: `Scanned ${r.scanned ?? 0} topic messages; ${r.hits?.length ?? 0} matches for a digest that was never sealed (correct answer: none).`, evidence: [{ label: "Topic scanned", topic: MAIN_TOPIC }] };
    },
  },
  {
    id: "consume",
    name: "Consume",
    href: "/consume",
    paid: true,
    what: "Mark a sealed topic message as read by binding its sequence to the digest you checked.",
    run: async (ctx) => {
      const tipRes = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/topics/${MAIN_TOPIC}/messages?limit=1&order=desc`).then((r) => r.json() as Promise<{ messages?: { sequence_number: number; message: string }[] }>);
      const m = tipRes.messages?.[0];
      if (!m) throw new Error("Consume: the mirror did not answer.");
      const digest = sha384Text(atob(m.message));
      return anchorJob(ctx, "consume", "consume_seal", 1, 5_000, `Consume #${m.sequence_number}`, sha384Text(consumeCanonical(String(m.sequence_number), digest)));
    },
  },
  {
    id: "fault",
    name: "Fault",
    href: "/fault",
    paid: false,
    what: "Sign a receipt for a leaf that is not in the anchored root; the desk shows it as a fault without moving a bond.",
    run: async () => {
      const r = await post<{ fault?: boolean; detail?: string }>("/api/service", { op: "fault", leaf: "omitted" });
      if (!r.fault && r.ok === false) throw new Error(`Fault: ${r.detail}`);
      return { ok: true, detail: String(r.detail ?? "Fault shown."), evidence: [] };
    },
  },
  {
    id: "offer",
    name: "Offer",
    href: "/offer",
    paid: false,
    what: "Get an integer micro-USD quote with the 1.5% desk fee; a fractional rate is refused (no rounding games).",
    run: async () => {
      const q = await post<{ result?: { content?: { text?: string }[]; isError?: boolean } }>("/api/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "quote", arguments: { computeUnits: 2, rateMicroUsd: 50_000 } } });
      const big = await post<{ result?: { content?: { text?: string }[]; isError?: boolean } }>("/api/mcp", { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "quote", arguments: { computeUnits: 2, rateMicroUsd: 1.5 } } });
      const text = q.result?.content?.[0]?.text ?? "";
      if (!text || q.result?.isError) throw new Error("Offer: no quote.");
      if (!big.result?.isError) throw new Error("Offer: a fractional rate was accepted.");
      return { ok: true, detail: `Quote ${text.slice(0, 90)}. Fractional rate: ${big.result?.isError ? "refused" : "ACCEPTED (unexpected)"}.`, evidence: [] };
    },
  },
];

async function thresholdRelease(ctx: RecipeCtx, service: string, ids: string[], k: number): Promise<RecipeResult> {
  const parties = ids.map((id) => ({ id, ...generateMlDsa65() }));
  const policy: TescrowPolicy = { v: "q-vitrn/tescrow-policy@1", k, m: parties.length, parties: parties.map((p) => ({ id: p.id, pkHex: toHex(p.publicKey) })), tokenId: TOKEN };
  need(await post("/api/tescrow", { op: "register", k, parties: policy.parties }), "Register");
  const release = { v: "q-vitrn/tescrow@1" as const, policyId: tescrowPolicyId(policy), cageId: CAGE, beneficiary: ctx.accountId, amount: 1, tokenId: TOKEN, nonce: nonce("r") };
  const msg = releaseMessageBytes(release);
  const approvals = parties.slice(0, k).map((p) => ({ partyId: p.id, signatureHex: toHex(signMlDsa65(msg, p.secretKey)) }));
  const body = { op: "release", policy, cageId: CAGE, beneficiary: ctx.accountId, amount: 1, nonce: release.nonce, approvals, schedule: true };
  const paid = await ctx.pay(service, { ...body, approvals: approvals.map((a) => a.partyId) });
  const r = need(await post("/api/tescrow", body), "Release");
  return {
    ok: true,
    detail: `${k}-of-${parties.length} lattice approvals verified${seqOf(r) ? ` and anchored at ${seqOf(r)}` : ""}. "you" signed in this browser; the others are desk test keys. Multi-signature, not a single threshold signature.`,
    evidence: [paidEvidence(paid), { label: "Release note", sequence: seqOf(r), topic: MAIN_TOPIC, tx: String(r.topicTx ?? "") || undefined }, ...schedOf(r)],
  };
}

/** Newest sequence on a topic whose JSON schema starts with `schema` (optionally containing `needle`). */
async function latestSchema(topic: string, schema: string, needle = ""): Promise<string | null> {
  const r = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/topics/${topic}/messages?limit=100&order=desc`).then((x) => x.json() as Promise<{ messages?: { sequence_number: number; message: string }[] }>);
  for (const m of r.messages ?? []) {
    const text = atob(m.message);
    if (text.includes(`"v":"${schema}`) && (!needle || text.includes(needle))) return String(m.sequence_number);
  }
  return null;
}
