/**
 * Every environment read the Midnight desk makes. Midnight only.
 * Values are never logged or returned. Only MIDNIGHT_* names are read here.
 */
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { hexToBytes } from "@noble/hashes/utils.js";

const te = new TextEncoder();

/** @param {Record<string, string | undefined>} [env] */
export function midnightSeedHex(env = process.env) {
  const hex = String(env.MIDNIGHT_SEED_HEX ?? "").replace(/^0x/, "").trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(hex) ? hex : "";
}

/** @param {Record<string, string | undefined>} [env] */
export function midnightIsProduction(env = process.env) {
  if (env.VERCEL_ENV) return env.VERCEL_ENV === "production";
  return env.NODE_ENV === "production";
}

/** @param {string} seedHex @param {string} info @param {number} length */
function derive(seedHex, info, length) {
  return hkdf(sha256, hexToBytes(seedHex), te.encode("qvitrn/midnight-desk/salt@1"), te.encode(info), length);
}

/**
 * Key for the Midnight write-session cookie. MIDNIGHT_SESSION_KEY when the owner sets one; otherwise a
 * domain-separated HKDF of the desk seed, so no new secret is needed. Null when neither exists.
 * @param {Record<string, string | undefined>} [env]
 */
export function midnightSessionKey(env = process.env) {
  const own = String(env.MIDNIGHT_SESSION_KEY ?? "");
  if (own.length >= 32) return sha256(te.encode(`qvitrn/midnight-session@1|${own}`));
  const seed = midnightSeedHex(env);
  return seed ? derive(seed, "qvitrn/midnight-session@1", 32) : null;
}

/**
 * Seed material for the persistent Midnight desk PQ key pair. MIDNIGHT_DESK_PQ_SEED_HEX when set;
 * otherwise HKDF of the desk seed. Same seed, same keys, on every instance and every deploy.
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ mlDsa: Uint8Array, slhDsa: Uint8Array } | null}
 */
export function midnightPqSeeds(env = process.env) {
  const own = String(env.MIDNIGHT_DESK_PQ_SEED_HEX ?? "").replace(/^0x/, "").trim().toLowerCase();
  const seed = /^[0-9a-f]{64}$/.test(own) ? own : midnightSeedHex(env);
  if (!seed) return null;
  return {
    mlDsa: derive(seed, "qvitrn/midnight-desk-pq@1|ML-DSA-87", 32),
    slhDsa: derive(seed, "qvitrn/midnight-desk-pq@1|SLH-DSA-SHA2-256f", 96),
  };
}
