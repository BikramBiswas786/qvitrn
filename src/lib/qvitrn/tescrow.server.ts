import { OPERATOR_ID, TOKEN_ID, TOPIC_ID } from "./constants";
import {
  TESCROW_ANCHOR_SCHEMA,
  approvalsDigest,
  policyIdOf,
  validatePolicyInput,
  validateReleaseInput,
  verifyQuorum,
  type TescrowApproval,
  type TescrowParty,
  type TescrowPolicy,
  type TescrowRelease,
} from "./tescrow";

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;

function operatorKeyHex(): string {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

function operatorReady(): boolean {
  return Boolean(operatorKeyHex());
}

type SdkClient = { close(): void; setOperator(...args: unknown[]): unknown; setDefaultMaxTransactionFee(...args: unknown[]): unknown; setMaxTransactionFee?(...args: unknown[]): unknown };

async function withOperatorClient<T>(fn: (sdk: typeof import("@hiero-ledger/sdk"), client: SdkClient) => Promise<T>): Promise<T> {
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

/** Desk/test helper: outside ECDSA private key is supplied (never logged). Not for live-user keys. */
export async function openTescrowCageWithOutsideKey(input: {
  k: number;
  parties: TescrowParty[];
  outsideEcdsaPrivateKeyHex: string;
  beneficiary: string;
  amount: number;
}): Promise<
  | {
      ok: true;
      policy: TescrowPolicy;
      policyId: string;
      cageId: string;
      createTx: string;
      associateTx: string;
      fundTx: string;
      amount: number;
      beneficiary: string;
      outsideEcdsaPubkeyHex: string;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded." };
  if (process.env.TESCROW_ALLOW_OUTSIDE_KEY !== "1") {
    return {
      ok: false,
      detail: "Refusing outside private key on the server unless TESCROW_ALLOW_OUTSIDE_KEY=1 (desk test only).",
    };
  }
  const policyCheck = validatePolicyInput({ k: input.k, parties: input.parties });
  if (!policyCheck.ok) return policyCheck;
  if (!ACCOUNT.test(input.beneficiary)) return { ok: false, detail: "beneficiary looks like 0.0.123." };
  if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 2) {
    return { ok: false, detail: "amount is 1 to 2 QVUSD (testnet prices stay at 1 or 2)." };
  }
  const outsideHex = input.outsideEcdsaPrivateKeyHex.replace(/^0x/, "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(outsideHex)) {
    return { ok: false, detail: "outsideEcdsaPrivateKeyHex must be 32-byte secp256k1 hex." };
  }

  try {
    return await withOperatorClient(async (sdk, client) => {
      const operatorKey = sdk.PrivateKey.fromStringECDSA(operatorKeyHex());
      const outsideKey = sdk.PrivateKey.fromStringECDSA(outsideHex);
      const threshold = new sdk.KeyList([operatorKey.publicKey, outsideKey.publicKey], 2);
      const created = await new sdk.AccountCreateTransaction()
        .setKeyWithoutAlias(threshold)
        .setInitialBalance(new sdk.Hbar(1))
        .execute(client as never);
      const createReceipt = await created.getReceipt(client as never);
      if (createReceipt.status.toString() !== "SUCCESS" || !createReceipt.accountId) {
        return { ok: false, detail: `Cage create failed: ${createReceipt.status.toString()}` };
      }
      const cageId = createReceipt.accountId.toString();

      const assoc = await new sdk.TokenAssociateTransaction()
        .setAccountId(sdk.AccountId.fromString(cageId))
        .setTokenIds([sdk.TokenId.fromString(TOKEN_ID)])
        .freezeWith(client as never);
      await assoc.sign(operatorKey);
      await assoc.sign(outsideKey);
      const assocExec = await assoc.execute(client as never);
      const assocReceipt = await assocExec.getReceipt(client as never);
      if (assocReceipt.status.toString() !== "SUCCESS") {
        return { ok: false, detail: `Associate failed: ${assocReceipt.status.toString()}` };
      }

      const fund = await new sdk.TransferTransaction()
        .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(OPERATOR_ID), -input.amount)
        .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(cageId), input.amount)
        .execute(client as never);
      const fundReceipt = await fund.getReceipt(client as never);
      if (fundReceipt.status.toString() !== "SUCCESS") {
        return { ok: false, detail: `Fund failed: ${fundReceipt.status.toString()}` };
      }

      return {
        ok: true,
        policy: policyCheck.policy,
        policyId: policyCheck.policyId,
        cageId,
        createTx: created.transactionId.toString(),
        associateTx: assocExec.transactionId.toString(),
        fundTx: fund.transactionId.toString(),
        amount: input.amount,
        beneficiary: input.beneficiary,
        outsideEcdsaPubkeyHex: outsideKey.publicKey.toStringRaw(),
        honesty:
          "PQ layer is multi-signature aggregation of independent ML-DSA-65 signatures, not a true lattice threshold scheme. Classical funds sit in a 2-of-2 ECDSA account.",
        detail: "Cage opened, associated, and funded. Release requires a PQ quorum before ScheduleCreate.",
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

/**
 * Public create path: builds policy id only (no private keys). Caller opens the classical cage out-of-band
 * or uses the desk test script. Prefer this on the live API.
 */
export function registerTescrowPolicy(input: {
  k: number;
  parties: TescrowParty[];
}): { ok: true; policy: TescrowPolicy; policyId: string; honesty: string } | { ok: false; detail: string } {
  const check = validatePolicyInput(input);
  if (!check.ok) return check;
  return {
    ok: true,
    policy: check.policy,
    policyId: check.policyId,
    honesty:
      "This registers an N-of-M ML-DSA-65 approval policy. It is multi-signature aggregation, not a true lattice threshold scheme (see ePrint 2026/013 and docs/qvitrn/THRESHOLD-ESCROW.md).",
  };
}

export async function releaseTescrow(input: {
  policy: TescrowPolicy;
  cageId: string;
  beneficiary: string;
  amount: number;
  nonce: string;
  approvals: TescrowApproval[];
  /** When true, ScheduleCreate after PQ verify (operator signs). Outside ECDSA must still ScheduleSign. */
  schedule?: boolean;
}): Promise<
  | {
      ok: true;
      policyId: string;
      cageId: string;
      beneficiary: string;
      amount: number;
      approvalsHash: string;
      releaseHash: string;
      topicSequence: string | null;
      topicTx: string | null;
      scheduleId: string | null;
      scheduleTx: string | null;
      acceptedPartyIds: string[];
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  const policyCheck = validatePolicyInput({ k: input.policy.k, parties: input.policy.parties, tokenId: input.policy.tokenId });
  if (!policyCheck.ok) return policyCheck;
  const releaseCheck = validateReleaseInput({
    policyId: policyCheck.policyId,
    cageId: input.cageId,
    beneficiary: input.beneficiary,
    amount: input.amount,
    tokenId: policyCheck.policy.tokenId,
    nonce: input.nonce,
  });
  if (!releaseCheck.ok) return releaseCheck;

  const quorum = verifyQuorum({
    policy: policyCheck.policy,
    release: releaseCheck.release,
    approvals: input.approvals,
  });
  if (!quorum.ok) return quorum;

  const { sha384OfCanonicalRelease } = await import("./tescrow");
  const releaseHash = sha384OfCanonicalRelease(releaseCheck.release);

  let topicSequence: string | null = null;
  let topicTx: string | null = null;
  let scheduleId: string | null = null;
  let scheduleTx: string | null = null;

  if (input.schedule) {
    if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded; cannot schedule." };
    try {
      await withOperatorClient(async (sdk, client) => {
        const anchor = {
          v: TESCROW_ANCHOR_SCHEMA,
          policyId: policyCheck.policyId,
          cageId: input.cageId,
          beneficiary: input.beneficiary,
          amount: input.amount,
          nonce: input.nonce,
          approvalsHash: quorum.approvalsHash,
          releaseHash,
          k: policyCheck.policy.k,
          m: policyCheck.policy.m,
          parties: quorum.accepted.map((a) => a.partyId),
          honesty: "ml-dsa-multisig-aggregation",
        };
        const message = JSON.stringify(anchor);
        if (Buffer.byteLength(message) > 1024) {
          throw new Error("Anchor message exceeds HCS 1024-byte limit.");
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
        topicSequence = topicReceipt.topicSequenceNumber ? topicReceipt.topicSequenceNumber.toString() : null;

        const releaseTx = new sdk.TransferTransaction()
          .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(input.cageId), -input.amount)
          .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(input.beneficiary), input.amount)
          .setTransactionMemo(`qvtescrow:${input.nonce}`.slice(0, 100));
        const scheduled = await new sdk.ScheduleCreateTransaction()
          .setScheduledTransaction(releaseTx)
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
    policyId: policyCheck.policyId,
    cageId: input.cageId,
    beneficiary: input.beneficiary,
    amount: input.amount,
    approvalsHash: quorum.approvalsHash,
    releaseHash,
    topicSequence,
    topicTx,
    scheduleId,
    scheduleTx,
    acceptedPartyIds: quorum.accepted.map((a) => a.partyId),
    honesty: quorum.detail,
    detail: input.schedule
      ? "PQ quorum verified, anchor on topic, ScheduleCreate submitted with the operator signature. The outside ECDSA key must ScheduleSign to execute."
      : "PQ quorum verified. Pass schedule:true to anchor and ScheduleCreate.",
  };
}

export async function verifyTescrowAnchor(sequence: string): Promise<
  | {
      ok: true;
      sequence: number;
      policyId: string;
      approvalsHash: string;
      releaseHash: string;
      cageId: string;
      beneficiary: string;
      amount: number;
      parties: string[];
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Sequence must be a topic number." };
  try {
    const response = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/topics/${TOPIC_ID}/messages/${sequence}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn-tescrow/1" },
    });
    if (!response.ok) return { ok: false, detail: `Mirror HTTP ${response.status}` };
    const row = (await response.json()) as { sequence_number: number; message: string };
    const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as Record<string, unknown>;
    if (note.v !== TESCROW_ANCHOR_SCHEMA) return { ok: false, detail: "Not a tescrow anchor." };
    return {
      ok: true,
      sequence: row.sequence_number,
      policyId: String(note.policyId ?? ""),
      approvalsHash: String(note.approvalsHash ?? ""),
      releaseHash: String(note.releaseHash ?? ""),
      cageId: String(note.cageId ?? ""),
      beneficiary: String(note.beneficiary ?? ""),
      amount: Number(note.amount ?? 0),
      parties: Array.isArray(note.parties) ? note.parties.map(String) : [],
      honesty: String(note.honesty ?? ""),
      detail: "Tescrow anchor read from the mirror.",
    };
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }
}

export { policyIdOf, approvalsDigest };
export type { TescrowPolicy, TescrowRelease, TescrowApproval, TescrowParty };
