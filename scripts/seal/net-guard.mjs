/**
 * Preload for the no-website run: node --import ./scripts/seal/net-guard.mjs tools/verify.mjs ...
 * Records every hostname the process resolves or fetches and refuses any host that is not in
 * NET_ALLOW (default: the Hedera testnet mirror). Writes the log to NET_GUARD_LOG if set.
 */
import dns from "node:dns";
import { appendFileSync } from "node:fs";

const allow = new Set((process.env.NET_ALLOW ?? "testnet.mirrornode.hedera.com").split(",").map((h) => h.trim()).filter(Boolean));
const log = (line) => {
  if (process.env.NET_GUARD_LOG) appendFileSync(process.env.NET_GUARD_LOG, line + "\n");
};
const origLookup = dns.lookup;
dns.lookup = function (host, ...rest) {
  const cb = rest[rest.length - 1];
  if (!allow.has(host)) {
    log(`BLOCKED dns ${host}`);
    const err = Object.assign(new Error(`net-guard: ${host} is not the mirror`), { code: "ENOTFOUND" });
    return process.nextTick(() => cb(err));
  }
  log(`allowed dns ${host}`);
  return origLookup.call(this, host, ...rest);
};
const origFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input.url);
  if (!allow.has(url.hostname)) {
    log(`BLOCKED fetch ${url.href}`);
    throw new Error(`net-guard: refused ${url.hostname}`);
  }
  log(`fetch ${url.href}`);
  return origFetch(input, init);
};
