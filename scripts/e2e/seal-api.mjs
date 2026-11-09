/**
 * Developer-side checks of /api/seal on the live site: precheck refusals (no charge), one paid
 * batch, replay of the same payment, a paid request the seal refuses (refund exactly once),
 * an ML-DSA-87 request refused (ML-DSA-65 only), and tools/verify.mjs on the new seal.
 *   BASE=https://qvitrn.vercel.app OUT=/workspace/e2e/seal-api node --experimental-strip-types scripts/e2e/seal-api.mjs
 */
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { randomBytes, createHash } from "node:crypto";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { ml_dsa65, ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import * as S from "../../scripts/seal/seal-core.mjs";
import { deskHeader, onboardWallet, pqKeys, refundSpend, spendLikeBrowser, status } from "./onboard-client.mjs";

const require = createRequire(new URL("../../package.json", import.meta.url));
const { Wallet } = require("ethers");
const BASE = process.env.BASE ?? "https://qvitrn.vercel.app";
const OUT = process.env.OUT ?? "/workspace/e2e/seal-api";
mkdirSync(join(OUT, "files"), { recursive: true });
const H = deskHeader();
const ev = { base: BASE, at: new Date().toISOString(), checks: [] };
const check = (name, ok, data) => {
  ev.checks.push({ name, ok, ...data });
  console.log(`${ok ? "ok  " : "BAD "} ${name} ${JSON.stringify(data).slice(0, 260)}`);
};
const post = async (body) => {
  const r = await fetch(`${BASE}/api/seal`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(290_000) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
// same as src/lib/qvitrn/seal-request.ts
const sealRequest = (i) => ({ v: "q-vitrn/seal-request@1", payer: i.payer, alg: "ML-DSA-65", n: i.n, bytes: i.bytes, root: i.root, key: i.key });
const sealRequestHash = (r) => createHash("sha384").update(JSON.stringify(r)).digest("hex");

const keyFile = "/workspace/secrets/e2e-fresh-keys.json";
const store = existsSync(keyFile) ? JSON.parse(readFileSync(keyFile, "utf8")) : {};
const wallet = new Wallet("0x" + randomBytes(32).toString("hex"));
const seed = randomBytes(32);
store[`seal-api-${Date.now()}`] = { address: wallet.address.toLowerCase(), privateKey: wallet.privateKey, pqSeedHex: seed.toString("hex") };
writeFileSync(keyFile, JSON.stringify(store, null, 2), { mode: 0o600 });
const keys = pqKeys(new Uint8Array(seed));
const evm = wallet.address.toLowerCase();
const ob = await onboardWallet(BASE, wallet, keys, H);
check("onboard fresh wallet", ob.ok, { evm, detail: ob.detail, sequence: ob.sequence, fundTx: ob.fundTx });
let payer = "";
for (let i = 0; i < 20 && !payer; i++) {
  const st = await status(BASE, evm);
  if (st.status?.onboarded && st.status.accountId) payer = st.status.accountId;
  else await new Promise((r) => setTimeout(r, 3000));
}
const credit0 = (await status(BASE, evm)).status?.credit;
check("account on mirror", Boolean(payer), { payer, credit: credit0 });

const files = [...Array(10)].map((_, i) => {
  const b = i === 9 ? randomBytes(1_000_000) : Buffer.from(`developer batch file ${i} ${Date.now()}\n`);
  const p = join(OUT, "files", `dev-${i}.${i === 9 ? "bin" : "txt"}`);
  writeFileSync(p, b);
  return { p, b: new Uint8Array(b) };
});
// leaf list items: { length, leaf }
const items = files.map((f) => ({ length: f.b.length, leaf: S.fileLeaf(f.b) }));
const make = (list, k = keys) => {
  const entries = list.map((x) => S.entry(x.length, x.leaf));
  const root = S.toHex(S.merkleRoot(entries));
  const bytes = list.reduce((t, x) => t + x.length, 0);
  const sig = ml_dsa65.sign(S.signedMessage({ root, n: list.length, bytes }), k.secretKey);
  return { payer, leaves: list.map((x) => ({ length: x.length, leaf: S.toHex(x.leaf) })), root, publicKeyHex: S.toHex(k.publicKey), signatureHex: S.toHex(sig), _bytes: bytes };
};
const strip = ({ _bytes, ...b }) => b;
const body = make(items);

const emptyHash = await post({ op: "precheck", ...strip(make([{ length: 3_995_383, leaf: S.EMPTY_STRING_SHA384 }, items[0]])) });
check('precheck refuses SHA-384("") presented for a 3,995,383-byte file', emptyHash.status === 400, { status: emptyHash.status, detail: emptyHash.body.detail });
const zeroLen = await post({ op: "precheck", ...strip(make([{ length: 0, leaf: S.EMPTY_FILE_LEAF }])) });
check("precheck refuses a zero-length leaf", zeroLen.status === 400, { status: zeroLen.status, detail: zeroLen.body.detail });
const flipped = body.signatureHex.slice(0, 200) + (parseInt(body.signatureHex.slice(200, 202), 16) ^ 1).toString(16).padStart(2, "0") + body.signatureHex.slice(202);
const badSig = await post({ op: "precheck", ...strip(body), signatureHex: flipped });
check("precheck refuses flipped signature byte", badSig.status === 400, { status: badSig.status, detail: badSig.body.detail });
const wrongLen = await post({ op: "precheck", ...strip(body), leaves: body.leaves.map((x, i) => (i === 0 ? { ...x, length: x.length + 1 } : x)) });
check("precheck refuses a declared length the signature does not cover", wrongLen.status === 400, { status: wrongLen.status, detail: wrongLen.body.detail });
const tooMany = await post({ op: "precheck", ...strip(body), leaves: [...Array(257)].map((_, i) => ({ length: 2, leaf: S.toHex(S.fileLeaf(S.utf8(`x${i}`))) })) });
check("precheck refuses 257 leaves", tooMany.status === 400, { status: tooMany.status, detail: tooMany.body.detail });
const k87 = ml_dsa87.keygen(new Uint8Array(randomBytes(32)));
const pre87 = await post({ op: "precheck", ...strip(body), alg: "ML-DSA-87", publicKeyHex: S.toHex(k87.publicKey) });
check("precheck refuses an ML-DSA-87 request (ML-DSA-65 only)", pre87.status === 400, { status: pre87.status, detail: pre87.body.detail });
const pre = await post({ op: "precheck", ...strip(body) });
const req = sealRequest({ payer, n: 10, bytes: body._bytes, root: body.root, key: S.keyId(keys.publicKey) });
check("precheck ok, request hash matches client", pre.status === 200 && pre.body.requestHash === sealRequestHash(req), { messages: pre.body.messages, price: pre.body.price });
const creditAfterPrecheck = (await status(BASE, evm)).status?.credit;
check("no charge for prechecks", creditAfterPrecheck === credit0, { credit0, creditAfterPrecheck });

const pay = await spendLikeBrowser(BASE, wallet, keys, "seal", req, H);
check("pay 1 QVUSD for the batch", pay.ok, { spendTx: pay.spendTx, sequence: pay.sequence, authHash: pay.authHash, detail: pay.detail });
const t = Date.now();
const sealed = await post({ op: "seal", ...strip(body), payment: { sequence: pay.sequence, authHash: pay.authHash } });
check("seal batch of 10 files", sealed.status === 200 && sealed.body.ok, { ms: Date.now() - t, sequence: sealed.body.sequence, material: sealed.body.material, announcement: sealed.body.announcement, messages: sealed.body.messages, detail: sealed.body.detail });
(sealed.body.proofs ?? []).forEach((p, i) => writeFileSync(join(OUT, `proof-${i}.json`), JSON.stringify(p)));
const replay = await post({ op: "seal", ...strip(body), payment: { sequence: pay.sequence, authHash: pay.authHash } });
check("replay of the same payment returns the same seal, no second write", replay.body.already === true && replay.body.sequence === sealed.body.sequence, { status: replay.status, sequence: replay.body.sequence });

const one = make([items[0]]);
const req2 = sealRequest({ payer, n: 1, bytes: one._bytes, root: one.root, key: req.key });
const pay2 = await spendLikeBrowser(BASE, wallet, keys, "seal", req2, H);
const wrong = await post({ op: "seal", ...strip(body), payment: { sequence: pay2.sequence, authHash: pay2.authHash } });
check("seal refuses a payment for a different batch", wrong.status === 402, { status: wrong.status, detail: wrong.body.detail, paySequence: pay2.sequence });
const r1 = await refundSpend(BASE, wallet, pay2.authHash, wrong.body.detail ?? "refused", H);
check("automatic refund", r1.ok && !r1.already, { refundSequence: r1.refundSequence, refundCreditTx: r1.refundCreditTx, detail: r1.detail });
const r2 = await refundSpend(BASE, wallet, pay2.authHash, "again", H);
check("second refund is refused as already done", r2.ok && r2.already === true, { detail: r2.detail });

let cli = "";
let cliExit = 0;
try {
  cli = execFileSync("node", [new URL("../../tools/verify.mjs", import.meta.url).pathname, "https://testnet.mirrornode.hedera.com", String(sealed.body.sequence)], { encoding: "utf8" });
} catch (e) {
  cli = String(e.stdout ?? "");
  cliExit = e.status ?? 2;
}
writeFileSync(join(OUT, `verify-mjs-${sealed.body.sequence}.txt`), `$ node tools/verify.mjs https://testnet.mirrornode.hedera.com ${sealed.body.sequence}\n${cli}exit code: ${cliExit}\n`);
check("tools/verify.mjs (mirror only) passes the API-made seal", cliExit === 0, { exit: cliExit, last: cli.trim().split("\n").at(-1) });
await new Promise((r) => setTimeout(r, 4000));
const credit1 = (await status(BASE, evm)).status?.credit;
check("credit: 2 paid, 1 refunded", credit1 === credit0 - 1, { credit0, credit1 });
ev.sealSeq = sealed.body.sequence;
ev.files = files.map((f) => f.p);
ev.payer = payer;
ev.ok = ev.checks.every((c) => c.ok);
writeFileSync(join(OUT, "evidence.json"), JSON.stringify(ev, null, 2));
console.log("RESULT", ev.ok ? "PASS" : "FAIL", ev.sealSeq);
