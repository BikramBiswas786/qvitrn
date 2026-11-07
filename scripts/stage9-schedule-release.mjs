// Create ScheduleCreate for cage 0.0.11357853 -> 0.0.11353344 (1 HBAR).
// Operator signs create + inner body. User later ScheduleSigns. Never prints keys.
import {
  AccountId, Client, Hbar, PrivateKey, ScheduleCreateTransaction,
  Timestamp, TopicId, TopicMessageSubmitTransaction, TransferTransaction,
} from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const CAGE = "0.0.11357853";
const USER = "0.0.11353344";
const TOPIC = "0.0.11345042";
const hex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!hex) { console.error(JSON.stringify({ ok:false, detail:"operator key missing" })); process.exit(1); }
const key = PrivateKey.fromStringECDSA(hex);
if (key.publicKey.toStringRaw() !== "029ca8a3024d3dc36404c66aa27103ab0603d97fcb610b2687f90ff960ce32678d") {
  console.error(JSON.stringify({ ok:false, detail:"operator key mismatch" })); process.exit(1);
}

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), key);
client.setMaxTransactionFee(new Hbar(5));

try {
  const release = new TransferTransaction()
    .addHbarTransfer(AccountId.fromString(CAGE), new Hbar(-1))
    .addHbarTransfer(AccountId.fromString(USER), new Hbar(1));

  // ~30 days; waitForExpiry false so it only runs when both keys have signed
  const exp = Timestamp.fromDate(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000));
  const create = await new ScheduleCreateTransaction()
    .setScheduledTransaction(release)
    .setExpirationTime(exp)
    .setWaitForExpiry(false)
    .setScheduleMemo("q-vitrn stage9 cage release")
    .freezeWith(client);
  await create.sign(key);
  const submitted = await create.execute(client);
  const receipt = await submitted.getReceipt(client);
  const status = receipt.status.toString();
  const scheduleId = receipt.scheduleId?.toString() ?? null;
  let sequence = null;
  if (status === "SUCCESS" && scheduleId) {
    const note = JSON.stringify({
      v: "q-vitrn/stage@2",
      stage: 9,
      path: "schedule-release",
      cage: CAGE,
      to: USER,
      amountHbar: 1,
      scheduleId,
      operatorSignedInner: true,
      userSignedInner: false,
      waitForExpiry: false,
    });
    const tx = await new TopicMessageSubmitTransaction()
      .setTopicId(TopicId.fromString(TOPIC))
      .setMessage(note)
      .execute(client);
    const tr = await tx.getReceipt(client);
    sequence = tr.topicSequenceNumber?.toString() ?? null;
  }
  console.log(JSON.stringify({
    ok: status === "SUCCESS",
    status,
    scheduleId,
    createTx: submitted.transactionId.toString(),
    sequence,
  }));
} catch (err) {
  console.error(JSON.stringify({ ok:false, detail: String(err?.message || err).slice(0, 400) }));
  process.exit(1);
} finally {
  client.close();
}
