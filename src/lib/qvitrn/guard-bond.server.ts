import { OPERATOR_ID, TOKEN_ID, TOPIC_ID } from "./constants";
import {
  BONDED_GUARD_HONESTY,
  DEFAULT_BOND_AMOUNT,
  GUARD_BOND_RETURN_SCHEMA,
  GUARD_BOND_SCHEMA,
  GUARD_SLASH_SCHEMA,
  GUARD_SLASH_THRESHOLD_HONESTY,
  GUARD_SLASH_THRESHOLD_SCHEMA,
  bondHashOf,
  detectEquivocation,
  evidenceHashOf,
  slashThresholdCanonical,
  slashThresholdHashOf,
  slashThresholdMessageBytes,
  validateBondInput,
  type GuardBond,
  type GuardSlashThresholdAuth,
} from "./guard";
import { verifyMlDsa65 } from "./mldsa";
import { ML_DSA_65 } from "./constants";
import { fromHex } from "./bytes";

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;
const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

function operatorKeyHex(): string {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

function operatorReady(): boolean {
  return Boolean(operatorKeyHex());
}

type SdkClient = {
  close(): void;
  setOperator(...args: unknown[]): unknown;
  setDefaultMaxTransactionFee(...args: unknown[]): unknown;
};

async function withOperatorClient<T>(
  fn: (sdk: typeof import("@hiero-ledger/sdk"), client: SdkClient) => Promise<T>,
): Promise<T> {
  const sdk = await import("@hiero-ledger/sdk");
  const client = sdk.Client.forTestnet() as unknown as SdkClient;
  client.setOperator(
    sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
    sdk.PrivateKey.fromStringECDSA(operatorKeyHex()),
  );
  client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
  try {
    return await fn(sdk, client);
  } finally {
    client.close();
  }
}

/**
 * Open a 2-of-2 bond cage (operator + challenger), fund bondAmount from operator,
 * anchor q-vitrn/guard-bond@1. Desk-test: challenger ECDSA must be supplied with GUARD_ALLOW_OUTSIDE_KEY=1.
 */
export async function postGuardBond(input: {
  commitHash: string;
  spender: string;
  challenger: string;
  challengerEcdsaPrivateKeyHex: string;
  bondAmount?: number;
  nonce: string;
}): Promise<
  | {
      ok: true;
      bond: GuardBond;
      bondHash: string;
      bondCageId: string;
      topicSequence: string;
      topicTx: string;
      fundTx: string;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded." };
  if (process.env.GUARD_ALLOW_OUTSIDE_KEY !== "1") {
    return {
      ok: false,
      detail: "Refusing challenger private key on the server unless GUARD_ALLOW_OUTSIDE_KEY=1 (desk test only).",
    };
  }
  const amount = input.bondAmount ?? DEFAULT_BOND_AMOUNT;
  const challengerHex = input.challengerEcdsaPrivateKeyHex.replace(/^0x/, "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(challengerHex)) {
    return { ok: false, detail: "challengerEcdsaPrivateKeyHex must be 32-byte hex." };
  }

  try {
    return await withOperatorClient(async (sdk, client) => {
      const opKey = sdk.PrivateKey.fromStringECDSA(operatorKeyHex());
      const challengerKey = sdk.PrivateKey.fromStringECDSA(challengerHex);
      const threshold = new sdk.KeyList([opKey.publicKey, challengerKey.publicKey], 2);
      const created = await new sdk.AccountCreateTransaction()
        .setKeyWithoutAlias(threshold)
        .setInitialBalance(new sdk.Hbar(1))
        .execute(client as never);
      const cr = await created.getReceipt(client as never);
      if (!cr.accountId) throw new Error("Bond cage create failed.");
      const bondCageId = cr.accountId.toString();

      const assoc = await new sdk.TokenAssociateTransaction()
        .setAccountId(cr.accountId)
        .setTokenIds([sdk.TokenId.fromString(TOKEN_ID)])
        .freezeWith(client as never);
      await assoc.sign(opKey);
      await assoc.sign(challengerKey);
      await (await assoc.execute(client as never)).getReceipt(client as never);

      const fund = await new sdk.TransferTransaction()
        .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(OPERATOR_ID), -amount)
        .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), cr.accountId, amount)
        .execute(client as never);
      await fund.getReceipt(client as never);

      const bondCheck = validateBondInput({
        commitHash: input.commitHash,
        bondCageId,
        spender: input.spender,
        challenger: input.challenger,
        bondAmount: amount,
        nonce: input.nonce,
      });
      if (!bondCheck.ok) throw new Error(bondCheck.detail);
      const bondHash = bondHashOf(bondCheck.bond);
      const note = {
        ...bondCheck.bond,
        bondHash,
        honesty: "bonded-on-spend-economic-deterrent",
      };
      const message = JSON.stringify(note);
      if (Buffer.byteLength(message) > 1024) throw new Error("Bond note exceeds HCS 1024-byte limit.");
      const topicSubmit = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(message)
        .execute(client as never);
      const topicReceipt = await topicSubmit.getReceipt(client as never);
      if (topicReceipt.status.toString() !== "SUCCESS") {
        throw new Error(`Topic submit failed: ${topicReceipt.status.toString()}`);
      }
      return {
        ok: true as const,
        bond: bondCheck.bond,
        bondHash,
        bondCageId,
        topicSequence: topicReceipt.topicSequenceNumber ? topicReceipt.topicSequenceNumber.toString() : "",
        topicTx: topicSubmit.transactionId.toString(),
        fundTx: fund.transactionId.toString(),
        honesty: BONDED_GUARD_HONESTY,
        detail: "Bond posted into 2-of-2 (operator+challenger) cage and anchored.",
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

/** Honest path: return bond to spender after a successful reveal (caller supplies proof sequences). */
export async function returnGuardBond(input: {
  bond: GuardBond;
  revealSequence: string;
  challengerEcdsaPrivateKeyHex: string;
}): Promise<
  | {
      ok: true;
      scheduleId: string;
      scheduleTx: string;
      topicSequence: string;
      topicTx: string;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded." };
  if (process.env.GUARD_ALLOW_OUTSIDE_KEY !== "1") {
    return { ok: false, detail: "Refusing challenger key unless GUARD_ALLOW_OUTSIDE_KEY=1." };
  }
  const challengerHex = input.challengerEcdsaPrivateKeyHex.replace(/^0x/, "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(challengerHex)) {
    return { ok: false, detail: "challengerEcdsaPrivateKeyHex must be 32-byte hex." };
  }
  // Soft-check reveal exists on mirror
  try {
    const response = await fetch(`${MIRROR}/topics/${TOPIC_ID}/messages/${input.revealSequence}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn-guard-bond/1" },
    });
    if (!response.ok) return { ok: false, detail: `Reveal sequence mirror HTTP ${response.status}` };
    const row = (await response.json()) as { message: string };
    const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as Record<string, unknown>;
    if (note.v !== "q-vitrn/guard-reveal@1") {
      return { ok: false, detail: "revealSequence is not a guard-reveal note." };
    }
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }

  try {
    return await withOperatorClient(async (sdk, client) => {
      const opKey = sdk.PrivateKey.fromStringECDSA(operatorKeyHex());
      const challengerKey = sdk.PrivateKey.fromStringECDSA(challengerHex);
      const releaseTx = new sdk.TransferTransaction()
        .addTokenTransfer(
          sdk.TokenId.fromString(TOKEN_ID),
          sdk.AccountId.fromString(input.bond.bondCageId),
          -input.bond.bondAmount,
        )
        .addTokenTransfer(
          sdk.TokenId.fromString(TOKEN_ID),
          sdk.AccountId.fromString(input.bond.spender),
          input.bond.bondAmount,
        );
      const scheduled = await new sdk.ScheduleCreateTransaction()
        .setScheduledTransaction(releaseTx)
        .execute(client as never);
      const schReceipt = await scheduled.getReceipt(client as never);
      if (schReceipt.status.toString() !== "SUCCESS" || !schReceipt.scheduleId) {
        throw new Error(`ScheduleCreate failed: ${schReceipt.status.toString()}`);
      }
      const scheduleId = schReceipt.scheduleId.toString();
      // Operator already paid create; challenger must cosign the 2-of-2 bond move.
      const signed = await new sdk.ScheduleSignTransaction()
        .setScheduleId(schReceipt.scheduleId)
        .freezeWith(client as never);
      await signed.sign(challengerKey);
      // Also need operator if create didn't count — ScheduleCreate with operator as payer may need both.
      await signed.sign(opKey);
      await (await signed.execute(client as never)).getReceipt(client as never);

      const note = {
        v: GUARD_BOND_RETURN_SCHEMA,
        bondHash: bondHashOf(input.bond),
        bondCageId: input.bond.bondCageId,
        spender: input.bond.spender,
        bondAmount: input.bond.bondAmount,
        revealSequence: Number(input.revealSequence),
        scheduleId,
        honesty: "bond-returned-honest-reveal",
      };
      const topicSubmit = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(JSON.stringify(note))
        .execute(client as never);
      const topicReceipt = await topicSubmit.getReceipt(client as never);
      return {
        ok: true as const,
        scheduleId,
        scheduleTx: scheduled.transactionId.toString(),
        topicSequence: topicReceipt.topicSequenceNumber ? topicReceipt.topicSequenceNumber.toString() : "",
        topicTx: topicSubmit.transactionId.toString(),
        honesty: BONDED_GUARD_HONESTY,
        detail: "Honest reveal verified on mirror; bond scheduled back to spender.",
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

/**
 * Slash bond to challenger on early-reveal evidence or equivocation.
 * reason: "early-reveal" | "equivocation"
 */
export async function slashGuardBond(input: {
  bond: GuardBond;
  reason: "early-reveal" | "equivocation";
  evidence: Record<string, unknown>;
  challengerEcdsaPrivateKeyHex: string;
}): Promise<
  | {
      ok: true;
      scheduleId: string;
      scheduleTx: string;
      topicSequence: string;
      topicTx: string;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded." };
  if (process.env.GUARD_ALLOW_OUTSIDE_KEY !== "1") {
    return { ok: false, detail: "Refusing challenger key unless GUARD_ALLOW_OUTSIDE_KEY=1." };
  }
  const challengerHex = input.challengerEcdsaPrivateKeyHex.replace(/^0x/, "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(challengerHex)) {
    return { ok: false, detail: "challengerEcdsaPrivateKeyHex must be 32-byte hex." };
  }

  if (input.reason === "equivocation") {
    const a = input.evidence.a as { accountId?: string; nonce?: string; spendHash?: string } | undefined;
    const b = input.evidence.b as { accountId?: string; nonce?: string; spendHash?: string } | undefined;
    if (!a?.accountId || !a.nonce || !a.spendHash || !b?.accountId || !b.nonce || !b.spendHash) {
      return { ok: false, detail: "equivocation evidence needs a and b with accountId, nonce, spendHash." };
    }
    const hit = detectEquivocation(
      { accountId: a.accountId, nonce: a.nonce, spendHash: a.spendHash },
      { accountId: b.accountId, nonce: b.nonce, spendHash: b.spendHash },
    );
    if (!hit.ok) return hit;
  } else if (input.reason === "early-reveal") {
    const revealAfter = Number(input.evidence.revealAfter ?? 0);
    const attemptedAt = Number(input.evidence.attemptedAt ?? 0);
    if (!revealAfter || !attemptedAt || attemptedAt >= revealAfter) {
      return { ok: false, detail: "early-reveal evidence needs attemptedAt < revealAfter." };
    }
  } else {
    return { ok: false, detail: "reason must be early-reveal or equivocation." };
  }

  try {
    return await withOperatorClient(async (sdk, client) => {
      const opKey = sdk.PrivateKey.fromStringECDSA(operatorKeyHex());
      const challengerKey = sdk.PrivateKey.fromStringECDSA(challengerHex);
      const slashTx = new sdk.TransferTransaction()
        .addTokenTransfer(
          sdk.TokenId.fromString(TOKEN_ID),
          sdk.AccountId.fromString(input.bond.bondCageId),
          -input.bond.bondAmount,
        )
        .addTokenTransfer(
          sdk.TokenId.fromString(TOKEN_ID),
          sdk.AccountId.fromString(input.bond.challenger),
          input.bond.bondAmount,
        );
      const scheduled = await new sdk.ScheduleCreateTransaction()
        .setScheduledTransaction(slashTx)
        .execute(client as never);
      const schReceipt = await scheduled.getReceipt(client as never);
      if (schReceipt.status.toString() !== "SUCCESS" || !schReceipt.scheduleId) {
        throw new Error(`ScheduleCreate failed: ${schReceipt.status.toString()}`);
      }
      const scheduleId = schReceipt.scheduleId.toString();
      const signed = await new sdk.ScheduleSignTransaction()
        .setScheduleId(schReceipt.scheduleId)
        .freezeWith(client as never);
      await signed.sign(challengerKey);
      await signed.sign(opKey);
      await (await signed.execute(client as never)).getReceipt(client as never);

      const note = {
        v: GUARD_SLASH_SCHEMA,
        bondHash: bondHashOf(input.bond),
        bondCageId: input.bond.bondCageId,
        challenger: input.bond.challenger,
        bondAmount: input.bond.bondAmount,
        reason: input.reason,
        evidence: input.evidence,
        scheduleId,
        honesty: "bond-slashed-to-challenger",
      };
      let message = JSON.stringify(note);
      if (Buffer.byteLength(message) > 1024) {
        note.evidence = { reason: input.reason, truncated: true };
        message = JSON.stringify(note);
      }
      const topicSubmit = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(message)
        .execute(client as never);
      const topicReceipt = await topicSubmit.getReceipt(client as never);
      return {
        ok: true as const,
        scheduleId,
        scheduleTx: scheduled.transactionId.toString(),
        topicSequence: topicReceipt.topicSequenceNumber ? topicReceipt.topicSequenceNumber.toString() : "",
        topicTx: topicSubmit.transactionId.toString(),
        honesty: BONDED_GUARD_HONESTY,
        detail: `Bond slashed to challenger (${input.reason}). Economic deterrent only — not Shor-proof.`,
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

export async function readGuardBondNote(sequence: string): Promise<
  | { ok: true; sequence: number; v: string; note: Record<string, unknown>; detail: string }
  | { ok: false; detail: string }
> {
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Sequence must be a topic number." };
  try {
    const response = await fetch(`${MIRROR}/topics/${TOPIC_ID}/messages/${sequence}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn-guard-bond/1" },
    });
    if (!response.ok) return { ok: false, detail: `Mirror HTTP ${response.status}` };
    const row = (await response.json()) as { sequence_number: number; message: string };
    const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as Record<string, unknown>;
    const allowed = [GUARD_BOND_SCHEMA, GUARD_BOND_RETURN_SCHEMA, GUARD_SLASH_SCHEMA];
    if (!allowed.includes(String(note.v))) return { ok: false, detail: "Not a guard-bond family note." };
    return {
      ok: true,
      sequence: row.sequence_number,
      v: String(note.v),
      note,
      detail: "Bonded-guard note on the mirror.",
    };
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }
}

export { ACCOUNT };


/**
 * W12: Slash bond only after a 2-of-3 threshold ML-DSA-65 verifies over the slash canonical.
 * The ECDSA schedule still moves tokens (Hedera keys); the PQ threshold is the app-layer gate.
 */
export async function slashGuardBondThreshold(input: {
  bond: GuardBond;
  reason: "early-reveal" | "equivocation";
  evidence: Record<string, unknown>;
  challengerEcdsaPrivateKeyHex: string;
  policyId: string;
  pk65Hex: string;
  signatureHex: string;
  nonce: string;
  active?: number[];
  rounds?: { roundsRoot: string };
}): Promise<
  | {
      ok: true;
      scheduleId: string;
      scheduleTx: string;
      topicSequence: string;
      topicTx: string;
      authHash: string;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded." };
  if (process.env.GUARD_ALLOW_OUTSIDE_KEY !== "1") {
    return { ok: false, detail: "Refusing challenger key unless GUARD_ALLOW_OUTSIDE_KEY=1." };
  }
  const challengerHex = input.challengerEcdsaPrivateKeyHex.replace(/^0x/, "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(challengerHex)) {
    return { ok: false, detail: "challengerEcdsaPrivateKeyHex must be 32-byte hex." };
  }

  if (input.reason === "equivocation") {
    const a = input.evidence.a as { accountId?: string; nonce?: string; spendHash?: string } | undefined;
    const b = input.evidence.b as { accountId?: string; nonce?: string; spendHash?: string } | undefined;
    if (!a?.accountId || !a.nonce || !a.spendHash || !b?.accountId || !b.nonce || !b.spendHash) {
      return { ok: false, detail: "equivocation evidence needs a and b with accountId, nonce, spendHash." };
    }
    const hit = detectEquivocation(
      { accountId: a.accountId, nonce: a.nonce, spendHash: a.spendHash },
      { accountId: b.accountId, nonce: b.nonce, spendHash: b.spendHash },
    );
    if (!hit.ok) return hit;
  } else if (input.reason === "early-reveal") {
    const revealAfter = Number(input.evidence.revealAfter ?? 0);
    const attemptedAt = Number(input.evidence.attemptedAt ?? 0);
    if (!revealAfter || !attemptedAt || attemptedAt >= revealAfter) {
      return { ok: false, detail: "early-reveal evidence needs attemptedAt < revealAfter." };
    }
  } else {
    return { ok: false, detail: "reason must be early-reveal or equivocation." };
  }

  const auth: GuardSlashThresholdAuth = {
    v: GUARD_SLASH_THRESHOLD_SCHEMA,
    bondHash: bondHashOf(input.bond),
    bondCageId: input.bond.bondCageId,
    challenger: input.bond.challenger,
    bondAmount: input.bond.bondAmount,
    reason: input.reason,
    evidenceHash: evidenceHashOf(input.evidence),
    policyId: input.policyId,
    nonce: input.nonce,
  };
  const msg = slashThresholdMessageBytes(auth);
  const pk = fromHex(input.pk65Hex.replace(/^0x/, "").toLowerCase());
  const sig = fromHex(input.signatureHex.replace(/^0x/, "").toLowerCase());
  if (pk.length !== ML_DSA_65.publicKeyBytes || sig.length !== ML_DSA_65.signatureBytes) {
    return { ok: false, detail: "pk65Hex / signatureHex must be ML-DSA-65 sizes." };
  }
  if (!verifyMlDsa65(sig, msg, pk)) {
    return { ok: false, detail: "2-of-3 threshold ML-DSA-65 slash authorization failed verify." };
  }

  try {
    return await withOperatorClient(async (sdk, client) => {
      const opKey = sdk.PrivateKey.fromStringECDSA(operatorKeyHex());
      const challengerKey = sdk.PrivateKey.fromStringECDSA(challengerHex);
      const slashTx = new sdk.TransferTransaction()
        .addTokenTransfer(
          sdk.TokenId.fromString(TOKEN_ID),
          sdk.AccountId.fromString(input.bond.bondCageId),
          -input.bond.bondAmount,
        )
        .addTokenTransfer(
          sdk.TokenId.fromString(TOKEN_ID),
          sdk.AccountId.fromString(input.bond.challenger),
          input.bond.bondAmount,
        );
      const scheduled = await new sdk.ScheduleCreateTransaction()
        .setScheduledTransaction(slashTx)
        .execute(client as never);
      const schReceipt = await scheduled.getReceipt(client as never);
      if (schReceipt.status.toString() !== "SUCCESS" || !schReceipt.scheduleId) {
        throw new Error(`ScheduleCreate failed: ${schReceipt.status.toString()}`);
      }
      const scheduleId = schReceipt.scheduleId.toString();
      const signed = await new sdk.ScheduleSignTransaction()
        .setScheduleId(schReceipt.scheduleId)
        .freezeWith(client as never);
      await signed.sign(challengerKey);
      await signed.sign(opKey);
      await (await signed.execute(client as never)).getReceipt(client as never);

      const note = {
        v: GUARD_SLASH_THRESHOLD_SCHEMA,
        bondHash: auth.bondHash,
        bondCageId: auth.bondCageId,
        challenger: auth.challenger,
        bondAmount: auth.bondAmount,
        reason: auth.reason,
        evidenceHash: auth.evidenceHash,
        policyId: auth.policyId,
        nonce: auth.nonce,
        scheduleId,
        active: input.active ?? null,
        roundsRoot: input.rounds?.roundsRoot ?? null,
        honesty: "w12-slash-requires-2of3-mldsa65",
      };
      let message = JSON.stringify(note);
      if (Buffer.byteLength(message) > 1024) {
        delete (note as { active?: unknown }).active;
        message = JSON.stringify(note);
      }
      const topicSubmit = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(message)
        .execute(client as never);
      const topicReceipt = await topicSubmit.getReceipt(client as never);
      return {
        ok: true as const,
        scheduleId,
        scheduleTx: scheduled.transactionId.toString(),
        topicSequence: topicReceipt.topicSequenceNumber ? topicReceipt.topicSequenceNumber.toString() : "",
        topicTx: topicSubmit.transactionId.toString(),
        authHash: slashThresholdHashOf(auth),
        honesty: GUARD_SLASH_THRESHOLD_HONESTY,
        detail: `W12: Bond slashed after 2-of-3 ML-DSA-65 auth (${input.reason}). Tiny testnet amounts; desk keys only.`,
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}
