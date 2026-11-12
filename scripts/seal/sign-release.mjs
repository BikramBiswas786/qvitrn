/**
 * Write public/tools sha384 files, RELEASE.json, and operator signatures.
 * HEDERA_OPERATOR_KEY must be the testnet operator 0.0.10015230.
 * The key is never printed.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { keccak_256 } from "@noble/hashes/sha3.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../public/tools");
const FILES = ["open-vault.mjs", "check-predicate.mjs", "verify.mjs"];
const ACCOUNT = "0.0.10015230";
const EVM = "0x620b69e63699edf397146d1306e38fc9f289f981";

export function releaseBody(lines) {
  return [`q-vitrn/release@1`, `account: ${ACCOUNT}`, `evm: ${EVM}`, ...lines.map((line) => line.trimEnd()), ""].join("\n");
}

function sha384Line(name) {
  const hash = createHash("sha384").update(readFileSync(join(root, name))).digest("hex");
  return `${hash}  ${name}\n`;
}

function sigText(name, signature) {
  return [
    `file: ${name}`,
    `signed-bytes: the ${name} file, including its trailing newline`,
    `scheme: EIP-191 personal_sign`,
    `account: ${ACCOUNT}`,
    `evm: ${EVM}`,
    `signature: ${signature}`,
    `not: This is the testnet operator key. It is not an independent release key. There is no signed binary.`,
    "",
  ].join("\n");
}

function signPersonal(message, privateKeyHex) {
  const body = new TextEncoder().encode(message);
  const prefix = new TextEncoder().encode(`\u0019Ethereum Signed Message:\n${body.length}`);
  const hashed = keccak_256(new Uint8Array([...prefix, ...body]));
  const sig = secp256k1.sign(hashed, privateKeyHex, { lowS: true });
  const compact = sig.toCompactRawBytes();
  const out = new Uint8Array(65);
  out.set(compact, 0);
  out[64] = sig.recovery + 27;
  return `0x${Array.from(out, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

async function main() {
  const key = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(key)) {
    console.error("HEDERA_OPERATOR_KEY missing");
    process.exit(1);
  }
  const address = `0x${Array.from(keccak_256(secp256k1.getPublicKey(key, false).slice(1)).slice(-20), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  if (address.toLowerCase() !== EVM) {
    console.error("key does not match operator evm");
    process.exit(1);
  }
  const lines = FILES.map((name) => {
    const line = sha384Line(name);
    const checksum = name.replace(/\.mjs$/, ".sha384");
    writeFileSync(join(root, checksum), line);
    writeFileSync(join(root, checksum.replace(/\.sha384$/, ".sig")), sigText(checksum, signPersonal(line, key)));
    return line;
  });
  const body = releaseBody(lines);
  const release = {
    v: "q-vitrn/release@1",
    date: "2026-11-12",
    account: ACCOUNT,
    evm: EVM,
    scheme: "EIP-191 personal_sign",
    not: "Testnet operator signature. Not an independent audit. Not a signed binary. Hedera public mirror /api/v1/files returns 404 for vault files; bytes are a FileContentsQuery.",
    files: lines.map((line) => {
      const [sha384, path] = line.trimEnd().split("  ");
      return { path, sha384 };
    }),
  };
  writeFileSync(join(root, "RELEASE.json"), JSON.stringify(release, null, 2) + "\n");
  writeFileSync(join(root, "RELEASE.body"), body);
  writeFileSync(join(root, "RELEASE.sig"), sigText("RELEASE.body", signPersonal(body, key)));
  console.log("release signed");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
