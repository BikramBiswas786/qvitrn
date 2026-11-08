import { OPERATOR_ID, TOPIC_ID } from "./constants";
import { sha384Hex } from "./hash";
import { fromHex } from "./bytes";
import { checkSegwit, checkWitnessFile, compactSegwitNote, SEGWIT_HONESTY, witnessBytes, type SegwitCheck } from "./segwit";

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

function operatorKeyHex(): string {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

type SdkClient = { close(): void };

async function mirrorAccount(accountId: string): Promise<{ evm: string } | { detail: string }> {
  const res = await fetch(`${MIRROR}/accounts/${accountId}`);
  if (!res.ok) return { detail: `Mirror account ${accountId} returned ${res.status}.` };
  const body = (await res.json()) as { evm_address?: string; key?: { _type?: string } };
  if (!body.evm_address) return { detail: "Mirror account has no evm_address." };
  if (body.key?._type && body.key._type !== "ECDSA_SECP256K1") {
    return { detail: `Account key is ${body.key._type}. This path needs ECDSA.` };
  }
  return { evm: body.evm_address };
}

async function readChunks(firstSequence: number, total: number, validStart: string): Promise<Uint8Array | null> {
  const res = await fetch(
    `${MIRROR}/topics/${TOPIC_ID}/messages?sequencenumber=gte:${firstSequence}&limit=${total + 2}&order=asc`,
  );
  if (!res.ok) return null;
  const body = (await res.json()) as {
    messages?: {
      message?: string;
      chunk_info?: { number?: number; total?: number; initial_transaction_id?: { transaction_valid_start?: string } };
    }[];
  };
  const rows: { number: number; bytes: Uint8Array }[] = [];
  for (const message of body.messages ?? []) {
    const info = message.chunk_info;
    if (!info || info.total !== total || !message.message) continue;
    if (info.initial_transaction_id?.transaction_valid_start !== validStart) continue;
    if (!info.number) continue;
    rows.push({ number: info.number, bytes: Buffer.from(message.message, "base64") });
  }
  if (rows.length !== total) return null;
  rows.sort((left, right) => left.number - right.number);
  for (let index = 0; index < total; index += 1) {
    if (rows[index]?.number !== index + 1) return null;
  }
  const size = rows.reduce((sum, row) => sum + row.bytes.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const row of rows) {
    out.set(row.bytes, offset);
    offset += row.bytes.length;
  }
  return out;
}

export async function anchorSegwit(input: {
  message: string;
  accountId: string;
  mldsaPkHex: string;
  mldsaSigHex: string;
  ecdsaSigHex: string;
}): Promise<
  | {
      ok: true;
      topicId: string;
      chunkSequence: string;
      chunkTotal: number;
      noteSequence: string;
      topicTx: string;
      noteTx: string;
      witnessSha384: string;
      noteBytes: number;
      witnessBytes: number;
      mirrorReadable: boolean;
      zk: false;
      da: "hcs-chunks";
      honesty: string;
    }
  | { ok: false; detail: string }
> {
  if (!operatorKeyHex()) return { ok: false, detail: "Operator key is not loaded. Nothing was written." };
  const account = await mirrorAccount(input.accountId);
  if ("detail" in account) return { ok: false, detail: account.detail };
  let checked: SegwitCheck;
  try {
    checked = checkSegwit({
      message: input.message,
      accountId: input.accountId,
      expectedEvm: account.evm,
      publicKey: fromHex(input.mldsaPkHex),
      signature: fromHex(input.mldsaSigHex),
      ecdsaSigHex: input.ecdsaSigHex,
    });
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : "Bad hex." };
  }
  if (!checked.ok) return checked;
  const packed = witnessBytes(input.message, fromHex(input.mldsaPkHex), fromHex(input.mldsaSigHex));
  if (sha384Hex(packed) !== checked.witnessSha384) {
    return { ok: false, detail: "Witness hash changed between check and write." };
  }
  const sdk = await import("@hiero-ledger/sdk");
  const client = sdk.Client.forTestnet() as unknown as SdkClient;
  (client as unknown as { setOperator: (...args: unknown[]) => void }).setOperator(
    sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
    sdk.PrivateKey.fromStringECDSA(operatorKeyHex()),
  );
  (client as unknown as { setDefaultMaxTransactionFee: (fee: unknown) => void }).setDefaultMaxTransactionFee(
    new sdk.Hbar(20),
  );
  try {
    const witnessSubmit = await new sdk.TopicMessageSubmitTransaction()
      .setTopicId(TOPIC_ID)
      .setMessage(Buffer.from(packed))
      .setMaxChunks(20)
      .execute(client as never);
    const witnessReceipt = await witnessSubmit.getReceipt(client as never);
    if (witnessReceipt.status.toString() !== "SUCCESS" || !witnessReceipt.topicSequenceNumber) {
      return { ok: false, detail: witnessReceipt.status.toString() };
    }
    const chunkSequence = Number(witnessReceipt.topicSequenceNumber.toString());
    const chunkTotal = Math.ceil(packed.length / 1024);
    const topicTx = witnessSubmit.transactionId.toString();
    const validStart = topicTx.split("@")[1] ?? "";
    let mirrorReadable = false;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const bytes = await readChunks(chunkSequence, chunkTotal, validStart);
      if (bytes) {
        mirrorReadable = checkWitnessFile(bytes, checked.witnessSha384).ok;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    const note = compactSegwitNote({
      chunkSequence: String(chunkSequence),
      chunkTotal,
      witnessSha384: checked.witnessSha384,
      accountId: input.accountId,
      ecdsaSigHex: input.ecdsaSigHex,
    });
    const noteSubmit = await new sdk.TopicMessageSubmitTransaction()
      .setTopicId(TOPIC_ID)
      .setMessage(note)
      .execute(client as never);
    const noteReceipt = await noteSubmit.getReceipt(client as never);
    if (noteReceipt.status.toString() !== "SUCCESS" || !noteReceipt.topicSequenceNumber) {
      return { ok: false, detail: noteReceipt.status.toString() };
    }
    return {
      ok: true,
      topicId: TOPIC_ID,
      chunkSequence: String(chunkSequence),
      chunkTotal,
      noteSequence: noteReceipt.topicSequenceNumber.toString(),
      topicTx,
      noteTx: noteSubmit.transactionId.toString(),
      witnessSha384: checked.witnessSha384,
      noteBytes: new TextEncoder().encode(note).length,
      witnessBytes: packed.length,
      mirrorReadable,
      zk: false,
      da: "hcs-chunks",
      honesty: SEGWIT_HONESTY,
    };
  } catch (err) {
    const secret = operatorKeyHex();
    let message = err instanceof Error ? err.message : "network_error";
    if (secret && message.includes(secret)) message = message.split(secret).join("[redacted]");
    return { ok: false, detail: message.slice(0, 280) };
  } finally {
    client.close();
  }
}

const FILE_ID = /^0\.0\.[1-9][0-9]{0,9}$/;

/** The public mirror hides file bytes. A paid consensus query does not. */
export async function readHfsFile(fileId: string): Promise<
  | {
      ok: true;
      fileId: string;
      bytes: number;
      sha384: string;
      source: "FileContentsQuery";
      mirrorRest: false;
      material: boolean;
      message: string | null;
      contentsBase64: string;
    }
  | { ok: false; detail: string }
> {
  if (!FILE_ID.test(fileId)) return { ok: false, detail: "File id looks like 0.0.123." };
  if (!operatorKeyHex()) return { ok: false, detail: "Operator key is not loaded, so the file query cannot be paid." };
  const sdk = await import("@hiero-ledger/sdk");
  const client = sdk.Client.forTestnet() as unknown as SdkClient;
  (client as unknown as { setOperator: (...args: unknown[]) => void }).setOperator(
    sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
    sdk.PrivateKey.fromStringECDSA(operatorKeyHex()),
  );
  try {
    const raw = await new sdk.FileContentsQuery()
      .setFileId(fileId)
      .setMaxQueryPayment(new sdk.Hbar(1))
      .execute(client as never);
    const bytes = new Uint8Array(raw);
    if (bytes.length > 262144) return { ok: false, detail: "File is larger than 256 KiB. Refusing to return it." };
    const digest = sha384Hex(bytes);
    const checked = checkWitnessFile(bytes, digest);
    return {
      ok: true,
      fileId,
      bytes: bytes.length,
      sha384: digest,
      source: "FileContentsQuery",
      mirrorRest: false,
      material: checked.ok,
      message: checked.ok ? checked.message : null,
      contentsBase64: Buffer.from(bytes).toString("base64"),
    };
  } catch (err) {
    const secret = operatorKeyHex();
    let message = err instanceof Error ? err.message : "query_failed";
    if (secret && message.includes(secret)) message = message.split(secret).join("[redacted]");
    return { ok: false, detail: message.slice(0, 280) };
  } finally {
    client.close();
  }
}
