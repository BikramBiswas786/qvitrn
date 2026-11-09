import { OPERATOR_ID, TOKEN_ID, TOPIC_ID } from "./constants";
import {
  GUARD_COMMIT_SCHEMA,
  GUARD_RECEIPT_SCHEMA,
  GUARD_REVEAL_SCHEMA,
  GUARD_SCHEMA,
  QUANTUM_CLOCK_CITATION,
  commitCanonical,
  commitHashOf,
  type GuardCommit,
  type GuardRegistration,
  type GuardSpend,
  pkSha384Of,
  registrationCanonical,
  spendHashOf,
  validateRegistrationInput,
  validateSpendInput,
  verifyCommitSignature,
  verifySpendSignature,
} from "./guard";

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

export async function registerGuard(input: {
  accountId: string;
  pkHex: string;
  nonce: string;
}): Promise<
  | {
      ok: true;
      registration: GuardRegistration;
      registrationId: string;
      pkSha384: string;
      topicSequence: string;
      topicTx: string;
      canonical: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  const check = validateRegistrationInput(input);
  if (!check.ok) return check;
  if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded." };
  const message = JSON.stringify({
    v: GUARD_SCHEMA,
    accountId: check.registration.accountId,
    pkSha384: check.registration.pkSha384,
    nonce: check.registration.nonce,
    registrationId: check.registrationId,
  });
  if (Buffer.byteLength(message) > 1024) {
    return { ok: false, detail: "Registration message exceeds HCS 1024-byte limit." };
  }
  try {
    return await withOperatorClient(async (sdk, client) => {
      const submit = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(message)
        .execute(client as never);
      const receipt = await submit.getReceipt(client as never);
      if (receipt.status.toString() !== "SUCCESS") {
        return { ok: false, detail: `Topic submit failed: ${receipt.status.toString()}` };
      }
      return {
        ok: true,
        registration: check.registration,
        registrationId: check.registrationId,
        pkSha384: check.registration.pkSha384,
        topicSequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : "",
        topicTx: submit.transactionId.toString(),
        canonical: registrationCanonical(check.registration),
        detail:
          "Registered. Topic holds accountId + pkSha384 under q-vitrn/guard@1. Full ML-DSA public key stays off-ledger (pass it on prepare).",
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

export async function readGuardRegistration(sequence: string): Promise<
  | {
      ok: true;
      sequence: number;
      accountId: string;
      pkSha384: string;
      nonce: string;
      registrationId: string | null;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Sequence must be a topic number." };
  try {
    const response = await fetch(`${MIRROR}/topics/${TOPIC_ID}/messages/${sequence}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn-guard/1" },
    });
    if (!response.ok) return { ok: false, detail: `Mirror HTTP ${response.status}` };
    const row = (await response.json()) as { sequence_number: number; message: string };
    const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as Record<string, unknown>;
    if (note.v !== GUARD_SCHEMA) return { ok: false, detail: "Not a guard registration." };
    return {
      ok: true,
      sequence: row.sequence_number,
      accountId: String(note.accountId ?? ""),
      pkSha384: String(note.pkSha384 ?? ""),
      nonce: String(note.nonce ?? ""),
      registrationId: typeof note.registrationId === "string" ? note.registrationId : null,
      detail: "Guard registration read from the mirror.",
    };
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }
}

/**
 * Open a classical 2-of-2 (operator + user ECDSA) cage, associate QVUSD, fund it.
 * Desk-test only when outsideEcdsaPrivateKeyHex is supplied (GUARD_ALLOW_OUTSIDE_KEY=1).
 * Production path: pass userEcdsaPublicKeyHex; associate returns a schedule for the user to cosign.
 */
export async function openGuardedAccount(input: {
  userEcdsaPublicKeyHex?: string;
  outsideEcdsaPrivateKeyHex?: string;
  amount: number;
}): Promise<
  | {
      ok: true;
      cageId: string;
      createTx: string;
      associateTx: string | null;
      associateScheduleId: string | null;
      fundTx: string | null;
      amount: number;
      operatorId: string;
      userEcdsaPubkeyHex: string;
      label: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded." };
  if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 2) {
    return { ok: false, detail: "amount is 1 to 2 QVUSD (testnet prices stay at 1 or 2)." };
  }
  const outsideHex = (input.outsideEcdsaPrivateKeyHex ?? "").replace(/^0x/, "").trim();
  const pubHex = (input.userEcdsaPublicKeyHex ?? "").replace(/^0x/, "").trim().toLowerCase();
  if (outsideHex) {
    if (process.env.GUARD_ALLOW_OUTSIDE_KEY !== "1") {
      return {
        ok: false,
        detail: "Refusing outside private key on the server unless GUARD_ALLOW_OUTSIDE_KEY=1 (desk test only).",
      };
    }
    if (!/^[0-9a-fA-F]{64}$/.test(outsideHex)) {
      return { ok: false, detail: "outsideEcdsaPrivateKeyHex must be 32-byte secp256k1 hex." };
    }
  } else if (!/^[0-9a-f]{66}$/.test(pubHex)) {
    return { ok: false, detail: "Need userEcdsaPublicKeyHex (33-byte compressed) or desk-test outside key." };
  }

  try {
    return await withOperatorClient(async (sdk, client) => {
      const operatorKey = sdk.PrivateKey.fromStringECDSA(operatorKeyHex());
      const userKey = outsideHex
        ? sdk.PrivateKey.fromStringECDSA(outsideHex)
        : null;
      const userPub = userKey ? userKey.publicKey : sdk.PublicKey.fromString(pubHex);
      const threshold = new sdk.KeyList([operatorKey.publicKey, userPub], 2);
      const created = await new sdk.AccountCreateTransaction()
        .setKeyWithoutAlias(threshold)
        .setInitialBalance(new sdk.Hbar(1))
        .execute(client as never);
      const createReceipt = await created.getReceipt(client as never);
      if (createReceipt.status.toString() !== "SUCCESS" || !createReceipt.accountId) {
        return { ok: false, detail: `Cage create failed: ${createReceipt.status.toString()}` };
      }
      const cageId = createReceipt.accountId.toString();

      let associateTx: string | null = null;
      let associateScheduleId: string | null = null;
      let fundTx: string | null = null;

      if (userKey) {
        const assoc = await new sdk.TokenAssociateTransaction()
          .setAccountId(sdk.AccountId.fromString(cageId))
          .setTokenIds([sdk.TokenId.fromString(TOKEN_ID)])
          .freezeWith(client as never);
        await assoc.sign(operatorKey);
        await assoc.sign(userKey);
        const assocExec = await assoc.execute(client as never);
        const assocReceipt = await assocExec.getReceipt(client as never);
        if (assocReceipt.status.toString() !== "SUCCESS") {
          return { ok: false, detail: `Associate failed: ${assocReceipt.status.toString()}` };
        }
        associateTx = assocExec.transactionId.toString();

        const fund = await new sdk.TransferTransaction()
          .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(OPERATOR_ID), -input.amount)
          .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(cageId), input.amount)
          .execute(client as never);
        const fundReceipt = await fund.getReceipt(client as never);
        if (fundReceipt.status.toString() !== "SUCCESS") {
          return { ok: false, detail: `Fund failed: ${fundReceipt.status.toString()}` };
        }
        fundTx = fund.transactionId.toString();
      } else {
        const assocTx = new sdk.TokenAssociateTransaction()
          .setAccountId(sdk.AccountId.fromString(cageId))
          .setTokenIds([sdk.TokenId.fromString(TOKEN_ID)]);
        const scheduled = await new sdk.ScheduleCreateTransaction()
          .setScheduledTransaction(assocTx)
          .execute(client as never);
        const schReceipt = await scheduled.getReceipt(client as never);
        if (schReceipt.status.toString() !== "SUCCESS" || !schReceipt.scheduleId) {
          return { ok: false, detail: `Associate ScheduleCreate failed: ${schReceipt.status.toString()}` };
        }
        associateScheduleId = schReceipt.scheduleId.toString();
        associateTx = scheduled.transactionId.toString();
      }

      return {
        ok: true,
        cageId,
        createTx: created.transactionId.toString(),
        associateTx,
        associateScheduleId,
        fundTx,
        amount: input.amount,
        operatorId: OPERATOR_ID,
        userEcdsaPubkeyHex: userPub.toStringRaw(),
        label: outsideHex ? "tested (desk-held test key)" : "awaiting user ScheduleSign for associate",
        detail: outsideHex
          ? "Cage opened, associated, and funded as a classical 2-of-2 (operator + user)."
          : "Cage opened. Associate is scheduled; user must ScheduleSign, then call fund.",
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

export async function fundGuardedAccount(input: {
  cageId: string;
  amount: number;
}): Promise<{ ok: true; fundTx: string; detail: string } | { ok: false; detail: string }> {
  if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded." };
  if (!ACCOUNT.test(input.cageId)) return { ok: false, detail: "cageId looks like 0.0.123." };
  if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 2) {
    return { ok: false, detail: "amount is 1 to 2 QVUSD (testnet prices stay at 1 or 2)." };
  }
  try {
    return await withOperatorClient(async (sdk, client) => {
      const fund = await new sdk.TransferTransaction()
        .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(OPERATOR_ID), -input.amount)
        .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(input.cageId), input.amount)
        .execute(client as never);
      const fundReceipt = await fund.getReceipt(client as never);
      if (fundReceipt.status.toString() !== "SUCCESS") {
        return { ok: false, detail: `Fund failed: ${fundReceipt.status.toString()}` };
      }
      return { ok: true, fundTx: fund.transactionId.toString(), detail: "Funded." };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

/**
 * Verify PQ spend approval, anchor receipt, ScheduleCreate the classical transfer.
 * Operator will not schedule without a valid ML-DSA-65 signature.
 */
export async function prepareGuardedSpend(input: {
  registerSequence: string;
  pkHex: string;
  signatureHex: string;
  accountId: string;
  to: string;
  amount: number;
  nonce: string;
  expiry: number;
  tokenId?: string;
  schedule?: boolean;
}): Promise<
  | {
      ok: true;
      spend: GuardSpend;
      spendHash: string;
      pkSha384: string;
      topicSequence: string | null;
      topicTx: string | null;
      scheduleId: string | null;
      scheduleTx: string | null;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  const reg = await readGuardRegistration(input.registerSequence);
  if (!reg.ok) return reg;
  if (reg.accountId !== input.accountId && reg.accountId) {
    // Binding is to the user's Hedera account; cage may differ. Require pk match only.
  }
  const expectedPk = reg.pkSha384;
  if (pkSha384Of(input.pkHex) !== expectedPk) {
    return { ok: false, detail: "pkHex does not match the registration on that sequence." };
  }
  const spendCheck = validateSpendInput({
    accountId: input.accountId,
    to: input.to,
    amount: input.amount,
    tokenId: input.tokenId,
    nonce: input.nonce,
    expiry: input.expiry,
  });
  if (!spendCheck.ok) return spendCheck;
  const verified = verifySpendSignature({
    spend: spendCheck.spend,
    pkHex: input.pkHex,
    signatureHex: input.signatureHex,
    expectedPkSha384: expectedPk,
  });
  if (!verified.ok) return verified;

  let topicSequence: string | null = null;
  let topicTx: string | null = null;
  let scheduleId: string | null = null;
  let scheduleTx: string | null = null;

  if (input.schedule !== false) {
    if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded; cannot schedule." };
    try {
      await withOperatorClient(async (sdk, client) => {
        const receiptMsg = {
          v: GUARD_RECEIPT_SCHEMA,
          registerSequence: Number(input.registerSequence),
          accountId: spendCheck.spend.accountId,
          to: spendCheck.spend.to,
          amount: spendCheck.spend.amount,
          tokenId: spendCheck.spend.tokenId,
          nonce: spendCheck.spend.nonce,
          expiry: spendCheck.spend.expiry,
          spendHash: verified.spendHash,
          pkSha384: expectedPk,
          boundAccountId: reg.accountId,
        };
        const message = JSON.stringify(receiptMsg);
        if (Buffer.byteLength(message) > 1024) {
          throw new Error("Receipt exceeds HCS 1024-byte limit.");
        }
        const topicSubmit = await new sdk.TopicMessageSubmitTransaction()
          .setTopicId(TOPIC_ID)
          .setMessage(message)
          .execute(client as never);
        const topicReceipt = await topicSubmit.getReceipt(client as never);
        if (topicReceipt.status.toString() !== "SUCCESS") {
          throw new Error(`Topic submit failed: ${topicReceipt.status.toString()}`);
        }
        topicTx = topicSubmit.transactionId.toString();
        topicSequence = topicReceipt.topicSequenceNumber
          ? topicReceipt.topicSequenceNumber.toString()
          : null;

        const transfer = new sdk.TransferTransaction()
          .addTokenTransfer(
            sdk.TokenId.fromString(spendCheck.spend.tokenId),
            sdk.AccountId.fromString(spendCheck.spend.accountId),
            -spendCheck.spend.amount,
          )
          .addTokenTransfer(
            sdk.TokenId.fromString(spendCheck.spend.tokenId),
            sdk.AccountId.fromString(spendCheck.spend.to),
            spendCheck.spend.amount,
          )
          .setTransactionMemo(`qvguard:${spendCheck.spend.nonce}`.slice(0, 100));
        const scheduled = await new sdk.ScheduleCreateTransaction()
          .setScheduledTransaction(transfer)
          .execute(client as never);
        const schReceipt = await scheduled.getReceipt(client as never);
        if (schReceipt.status.toString() !== "SUCCESS" || !schReceipt.scheduleId) {
          throw new Error(`ScheduleCreate failed: ${schReceipt.status.toString()}`);
        }
        scheduleId = schReceipt.scheduleId.toString();
        scheduleTx = scheduled.transactionId.toString();
      });
    } catch (err) {
      return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
    }
  }

  return {
    ok: true,
    spend: spendCheck.spend,
    spendHash: verified.spendHash,
    pkSha384: expectedPk,
    topicSequence,
    topicTx,
    scheduleId,
    scheduleTx,
    detail:
      input.schedule === false
        ? "PQ spend verified. Pass schedule:true (default) to anchor and ScheduleCreate."
        : "PQ spend verified, receipt on topic, ScheduleCreate submitted with the operator signature. User must ScheduleSign to execute.",
  };
}

/** Refuse: classical schedule without a PQ signature. Always fails closed. */
export function refuseClassicalOnlySpend(): { ok: false; detail: string } {
  return {
    ok: false,
    detail:
      "Refused. The desk will not ScheduleCreate a guarded spend without a valid ML-DSA-65 signature over q-vitrn/guard-spend@1.",
  };
}

export async function verifyGuardReceipt(sequence: string): Promise<
  | {
      ok: true;
      sequence: number;
      spendHash: string;
      accountId: string;
      to: string;
      amount: number;
      pkSha384: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Sequence must be a topic number." };
  try {
    const response = await fetch(`${MIRROR}/topics/${TOPIC_ID}/messages/${sequence}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn-guard/1" },
    });
    if (!response.ok) return { ok: false, detail: `Mirror HTTP ${response.status}` };
    const row = (await response.json()) as { sequence_number: number; message: string };
    const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as Record<string, unknown>;
    if (note.v !== GUARD_RECEIPT_SCHEMA && note.v !== GUARD_SCHEMA) {
      return { ok: false, detail: "Not a guard registration or receipt." };
    }
    return {
      ok: true,
      sequence: row.sequence_number,
      spendHash: String(note.spendHash ?? note.registrationId ?? ""),
      accountId: String(note.accountId ?? ""),
      to: String(note.to ?? ""),
      amount: Number(note.amount ?? 0),
      pkSha384: String(note.pkSha384 ?? ""),
      detail: note.v === GUARD_SCHEMA ? "Guard registration on the mirror." : "Guard spend receipt on the mirror.",
    };
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }
}

export { spendHashOf, pkSha384Of };

async function readGuardCommit(sequence: string): Promise<
  | { ok: true; commit: GuardCommit; sequence: number; consensusSeconds: number }
  | { ok: false; detail: string }
> {
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Sequence must be a topic number." };
  try {
    const response = await fetch(`${MIRROR}/topics/${TOPIC_ID}/messages/${sequence}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn-guard-clock/1" },
    });
    if (!response.ok) return { ok: false, detail: `Mirror HTTP ${response.status}` };
    const row = (await response.json()) as {
      sequence_number: number;
      message: string;
      consensus_timestamp: string;
    };
    const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as Record<string, unknown>;
    if (note.v !== GUARD_COMMIT_SCHEMA) return { ok: false, detail: "Not a guard clock commit." };
    const commit: GuardCommit = {
      v: GUARD_COMMIT_SCHEMA,
      accountId: String(note.accountId ?? ""),
      to: String(note.to ?? ""),
      amount: Number(note.amount ?? 0),
      tokenId: String(note.tokenId ?? TOKEN_ID),
      nonce: String(note.nonce ?? ""),
      revealAfter: Number(note.revealAfter ?? 0),
      windowSeconds: Number(note.windowSeconds ?? 0),
      spendHash: String(note.spendHash ?? ""),
    };
    const consensusSeconds = Math.floor(Number(row.consensus_timestamp));
    return { ok: true, commit, sequence: row.sequence_number, consensusSeconds };
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }
}

/** PQ-signed commit anchored first; classical spend waits for the clock window. */
export async function commitGuardedSpend(input: {
  registerSequence: string;
  pkHex: string;
  signatureHex: string;
  commit: GuardCommit;
}): Promise<
  | {
      ok: true;
      commitHash: string;
      topicSequence: string;
      topicTx: string;
      revealAfter: number;
      windowSeconds: number;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  const reg = await readGuardRegistration(input.registerSequence);
  if (!reg.ok) return reg;
  if (pkSha384Of(input.pkHex) !== reg.pkSha384) {
    return { ok: false, detail: "pkHex does not match the registration on that sequence." };
  }
  const verified = verifyCommitSignature({
    commit: input.commit,
    pkHex: input.pkHex,
    signatureHex: input.signatureHex,
    expectedPkSha384: reg.pkSha384,
  });
  if (!verified.ok) return verified;
  if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded." };

  try {
    return await withOperatorClient(async (sdk, client) => {
      const note = {
        v: GUARD_COMMIT_SCHEMA,
        accountId: input.commit.accountId,
        to: input.commit.to,
        amount: input.commit.amount,
        tokenId: input.commit.tokenId,
        nonce: input.commit.nonce,
        revealAfter: input.commit.revealAfter,
        windowSeconds: input.commit.windowSeconds,
        spendHash: input.commit.spendHash,
        commitHash: verified.commitHash,
        registerSequence: Number(input.registerSequence),
        citation: "babbush-2026-secp256k1",
      };
      const message = JSON.stringify(note);
      if (Buffer.byteLength(message) > 1024) throw new Error("Commit exceeds HCS 1024-byte limit.");
      const submit = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(message)
        .execute(client as never);
      const receipt = await submit.getReceipt(client as never);
      if (receipt.status.toString() !== "SUCCESS") {
        throw new Error(`Topic submit failed: ${receipt.status.toString()}`);
      }
      return {
        ok: true as const,
        commitHash: verified.commitHash,
        topicSequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : "",
        topicTx: submit.transactionId.toString(),
        revealAfter: input.commit.revealAfter,
        windowSeconds: input.commit.windowSeconds,
        detail: `Clock commit on topic. Do not reveal until ${input.commit.revealAfter}. ${QUANTUM_CLOCK_CITATION}`,
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

/** After the confirmation window, reveal matching spend and ScheduleCreate. */
export async function revealGuardedSpend(input: {
  commitSequence: string;
  registerSequence: string;
  pkHex: string;
  /** Optional second PQ signature over the spend intent itself. */
  spendSignatureHex: string;
  spend: GuardSpend;
  schedule?: boolean;
}): Promise<
  | {
      ok: true;
      spendHash: string;
      commitHash: string;
      topicSequence: string | null;
      topicTx: string | null;
      scheduleId: string | null;
      scheduleTx: string | null;
      waitedSeconds: number;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  const commitRow = await readGuardCommit(input.commitSequence);
  if (!commitRow.ok) return commitRow;
  const now = Math.floor(Date.now() / 1000);
  if (now < commitRow.commit.revealAfter) {
    return {
      ok: false,
      detail: `Clock window still open. revealAfter=${commitRow.commit.revealAfter}, now=${now}, wait ${commitRow.commit.revealAfter - now}s.`,
    };
  }
  const spendCheck = validateSpendInput({
    accountId: input.spend.accountId,
    to: input.spend.to,
    amount: input.spend.amount,
    tokenId: input.spend.tokenId,
    nonce: input.spend.nonce,
    expiry: input.spend.expiry,
  });
  if (!spendCheck.ok) return spendCheck;
  const spendHash = spendHashOf(spendCheck.spend);
  if (spendHash !== commitRow.commit.spendHash) {
    return { ok: false, detail: "Reveal spendHash does not match the anchored commit." };
  }
  if (
    spendCheck.spend.accountId !== commitRow.commit.accountId ||
    spendCheck.spend.to !== commitRow.commit.to ||
    spendCheck.spend.amount !== commitRow.commit.amount ||
    spendCheck.spend.tokenId !== commitRow.commit.tokenId ||
    spendCheck.spend.nonce !== commitRow.commit.nonce
  ) {
    return { ok: false, detail: "Reveal fields do not match the commit." };
  }

  const reg = await readGuardRegistration(input.registerSequence);
  if (!reg.ok) return reg;
  if (pkSha384Of(input.pkHex) !== reg.pkSha384) {
    return { ok: false, detail: "pkHex does not match the registration." };
  }
  const verified = verifySpendSignature({
    spend: spendCheck.spend,
    pkHex: input.pkHex,
    signatureHex: input.spendSignatureHex,
    expectedPkSha384: reg.pkSha384,
  });
  if (!verified.ok) return verified;

  const waitedSeconds = Math.max(0, now - commitRow.consensusSeconds);
  let topicSequence: string | null = null;
  let topicTx: string | null = null;
  let scheduleId: string | null = null;
  let scheduleTx: string | null = null;

  if (input.schedule !== false) {
    if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded; cannot schedule." };
    try {
      await withOperatorClient(async (sdk, client) => {
        const revealNote = {
          v: GUARD_REVEAL_SCHEMA,
          commitSequence: Number(input.commitSequence),
          registerSequence: Number(input.registerSequence),
          accountId: spendCheck.spend.accountId,
          to: spendCheck.spend.to,
          amount: spendCheck.spend.amount,
          tokenId: spendCheck.spend.tokenId,
          nonce: spendCheck.spend.nonce,
          spendHash,
          commitHash: commitHashOf(commitRow.commit),
          waitedSeconds,
          windowSeconds: commitRow.commit.windowSeconds,
          citation: "babbush-2026-secp256k1",
        };
        const message = JSON.stringify(revealNote);
        if (Buffer.byteLength(message) > 1024) throw new Error("Reveal exceeds HCS 1024-byte limit.");
        const topicSubmit = await new sdk.TopicMessageSubmitTransaction()
          .setTopicId(TOPIC_ID)
          .setMessage(message)
          .execute(client as never);
        const topicReceipt = await topicSubmit.getReceipt(client as never);
        if (topicReceipt.status.toString() !== "SUCCESS") {
          throw new Error(`Topic submit failed: ${topicReceipt.status.toString()}`);
        }
        topicTx = topicSubmit.transactionId.toString();
        topicSequence = topicReceipt.topicSequenceNumber ? topicReceipt.topicSequenceNumber.toString() : null;

        const transfer = new sdk.TransferTransaction()
          .addTokenTransfer(
            sdk.TokenId.fromString(spendCheck.spend.tokenId),
            sdk.AccountId.fromString(spendCheck.spend.accountId),
            -spendCheck.spend.amount,
          )
          .addTokenTransfer(
            sdk.TokenId.fromString(spendCheck.spend.tokenId),
            sdk.AccountId.fromString(spendCheck.spend.to),
            spendCheck.spend.amount,
          )
          .setTransactionMemo(`qvguard:${spendCheck.spend.nonce}`.slice(0, 100));
        const scheduled = await new sdk.ScheduleCreateTransaction()
          .setScheduledTransaction(transfer)
          .execute(client as never);
        const schReceipt = await scheduled.getReceipt(client as never);
        if (schReceipt.status.toString() !== "SUCCESS" || !schReceipt.scheduleId) {
          throw new Error(`ScheduleCreate failed: ${schReceipt.status.toString()}`);
        }
        scheduleId = schReceipt.scheduleId.toString();
        scheduleTx = scheduled.transactionId.toString();
      });
    } catch (err) {
      return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
    }
  }

  return {
    ok: true,
    spendHash,
    commitHash: commitHashOf(commitRow.commit),
    topicSequence,
    topicTx,
    scheduleId,
    scheduleTx,
    waitedSeconds,
    detail:
      input.schedule === false
        ? `Clock window cleared (${waitedSeconds}s since commit consensus). Pass schedule:true to anchor reveal and ScheduleCreate.`
        : `Clock window cleared (${waitedSeconds}s). Reveal on topic; ScheduleCreate submitted. ${QUANTUM_CLOCK_CITATION}`,
  };
}

export { readGuardCommit, commitCanonical, commitHashOf };
