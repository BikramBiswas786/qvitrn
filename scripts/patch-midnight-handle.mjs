/**
 * Two copies of wallet-sdk-abstractions end up in the server function.
 * A private field cannot be read across those copies, so fee payment dies.
 * Share the carried transaction on globalThis so either copy can read it.
 */
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../node_modules/@midnightntwrk/wallet-sdk-abstractions/dist/WalletTransaction.js", import.meta.url);
const source = readFileSync(file, "utf8");
if (source.includes("__qvitrnWalletTx")) {
  console.log("midnight handle patch already applied");
  process.exit(0);
}
const marker = "const WIRE_FORMAT = 1;";
const shared = `const WIRE_FORMAT = 1;
const carriedBy = globalThis.__qvitrnWalletTx || (globalThis.__qvitrnWalletTx = new WeakMap());`;
const ctor = `    constructor(protocolVersion, stage, carried) {
        this.protocolVersion = protocolVersion;
        this.stage = stage;
        this.#carried = carried;
    }`;
const ctorNext = `    constructor(protocolVersion, stage, carried) {
        this.protocolVersion = protocolVersion;
        this.stage = stage;
        this.#carried = carried;
        carriedBy.set(this, carried);
    }`;
const unwrap = `        if (!WalletTransaction.is(handle)) {
            return Either.left(new ForeignTransactionHandleError({
                message: 'This transaction handle was sealed by another copy of @midnightntwrk/wallet-sdk-abstractions, so this ' +
                    'copy cannot read the transaction it carries. Two copies are installed side by side: deduplicate the ' +
                    'package so that the application and the SDK share one.',
            }));
        }`;
const unwrapNext = `        const carried = handle && typeof handle === 'object' ? carriedBy.get(handle) : undefined;
        if (!WalletTransaction.is(handle) && carried === undefined) {
            return Either.left(new ForeignTransactionHandleError({
                message: 'This transaction handle was sealed by another copy of @midnightntwrk/wallet-sdk-abstractions, so this ' +
                    'copy cannot read the transaction it carries. Two copies are installed side by side: deduplicate the ' +
                    'package so that the application and the SDK share one.',
            }));
        }`;
const ret = "        return Either.right(handle.#carried);";
const retNext = "        return Either.right(carried !== undefined ? carried : handle.#carried);";
let next = source;
for (const [from, to] of [[marker, shared], [ctor, ctorNext], [unwrap, unwrapNext], [ret, retNext]]) {
  if (!next.includes(from)) {
    console.error("midnight handle patch could not find a target");
    process.exit(1);
  }
  next = next.replace(from, to);
}
writeFileSync(file, next);
console.log("midnight handle patch applied");
