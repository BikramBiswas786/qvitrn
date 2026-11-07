// Freeze an unsigned ScheduleSign for the user to sign. Payer = user account.
import {
  AccountId, Client, Hbar, ScheduleId, ScheduleSignTransaction, TransactionId,
} from "@hiero-ledger/sdk";

const USER = process.env.SCHEDULE_SIGNER || "0.0.11353344";
const SCHEDULE = process.env.SCHEDULE_ID;
if (!SCHEDULE) { console.error(JSON.stringify({ ok:false, detail:"SCHEDULE_ID required" })); process.exit(1); }

const client = Client.forTestnet();
try {
  const tx = new ScheduleSignTransaction()
    .setScheduleId(ScheduleId.fromString(SCHEDULE))
    .setTransactionId(TransactionId.generate(AccountId.fromString(USER)))
    .setMaxTransactionFee(new Hbar(2));
  await tx.freezeWith(client);
  console.log(JSON.stringify({
    ok: true,
    scheduleId: SCHEDULE,
    payer: USER,
    transactionHex: Buffer.from(tx.toBytes()).toString("hex"),
    detail: "Sign these bytes with the outside account key, then broadcast. The operator must not sign this ScheduleSign.",
  }));
} catch (e) {
  console.error(JSON.stringify({ ok:false, detail:String(e?.message||e).slice(0,300) }));
  process.exit(1);
} finally { client.close(); }
