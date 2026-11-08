/**
 * @qvitrn/falcon-wasm — PQClean Falcon-padded-512/1024 (clean) via WASM.
 *
 * HONESTY: Round-3 Falcon (padded), NOT final FIPS 206 FN-DSA (draft/unpublished as of Nov 2026).
 */

export const FALCON_512 = Object.freeze({
  publicKeyBytes: 897,
  secretKeyBytes: 1281,
  signatureBytes: 666,
  algName: "Falcon-padded-512",
});

export const FALCON_1024 = Object.freeze({
  publicKeyBytes: 1793,
  secretKeyBytes: 2305,
  signatureBytes: 1280,
  algName: "Falcon-padded-1024",
});

export const FALCON_HONESTY =
  "Round-3 Falcon-padded (PQClean clean) via WASM — NOT final FIPS 206 FN-DSA. Desk PoC. Update when FIPS 206 ships if encodings differ.";

function sizes(level) {
  return level === 1024 ? FALCON_1024 : FALCON_512;
}

let cached = null;

async function resolveWasmBinary(wasmPath) {
  if (typeof window === "undefined") {
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    const { dirname, join } = await import("node:path");
    const __dirname = dirname(fileURLToPath(import.meta.url));
    const resolved = wasmPath || join(__dirname, "..", "dist", "falcon.wasm");
    return readFileSync(resolved);
  }
  const url = wasmPath || "/falcon.wasm";
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch Falcon WASM from ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function resolveFactory() {
  if (typeof window === "undefined") {
    const { fileURLToPath } = await import("node:url");
    const { dirname, join } = await import("node:path");
    const { pathToFileURL } = await import("node:url");
    const __dirname = dirname(fileURLToPath(import.meta.url));
    const jsPath = join(__dirname, "..", "dist", "falcon.js");
    return (await import(pathToFileURL(jsPath).href)).default;
  }
  // Absolute public URL — keep as runtime string so bundlers do not resolve at build time.
  const browserFactory = "/falcon-wasm-factory.js";
  return (await import(/* @vite-ignore */ browserFactory)).default;
}

/**
 * @param {string} [wasmPath]
 */
export async function loadFalcon(wasmPath) {
  if (cached) {
    await cached.ready;
    return cached;
  }

  const factory = await resolveFactory();
  const wasmBinary = await resolveWasmBinary(wasmPath);
  const Module = await factory({ wasmBinary });

  function malloc(n) {
    const p = Module._malloc(n);
    if (!p) throw new Error("Falcon WASM malloc failed");
    return p;
  }
  function writeBytes(ptr, bytes) {
    Module.HEAPU8.set(bytes, ptr);
  }
  function readBytes(ptr, n) {
    return Module.HEAPU8.slice(ptr, ptr + n);
  }

  function keygen(level = 512) {
    const s = sizes(level);
    const pk = malloc(s.publicKeyBytes);
    const sk = malloc(s.secretKeyBytes);
    try {
      const rc = level === 1024 ? Module._falcon1024_keypair(pk, sk) : Module._falcon512_keypair(pk, sk);
      if (rc !== 0) throw new Error(`Falcon-${level} keygen failed (${rc})`);
      return { publicKey: readBytes(pk, s.publicKeyBytes), secretKey: readBytes(sk, s.secretKeyBytes) };
    } finally {
      Module._free(pk);
      Module._free(sk);
    }
  }

  function sign(secretKey, message, level = 512) {
    const s = sizes(level);
    if (secretKey.length !== s.secretKeyBytes) {
      throw new Error(`Secret key length ${secretKey.length} != Falcon-${level} ${s.secretKeyBytes}`);
    }
    const sk = malloc(s.secretKeyBytes);
    const msg = malloc(message.length || 1);
    const sig = malloc(s.signatureBytes);
    const siglenPtr = malloc(4);
    try {
      writeBytes(sk, secretKey);
      if (message.length) writeBytes(msg, message);
      Module.HEAPU32[siglenPtr >> 2] = s.signatureBytes;
      const rc =
        level === 1024
          ? Module._falcon1024_sign(sig, siglenPtr, msg, message.length, sk)
          : Module._falcon512_sign(sig, siglenPtr, msg, message.length, sk);
      if (rc !== 0) throw new Error(`Falcon-${level} sign failed (${rc})`);
      const siglen = Module.HEAPU32[siglenPtr >> 2];
      if (siglen !== s.signatureBytes) throw new Error(`Falcon-${level} unexpected siglen ${siglen}`);
      return readBytes(sig, siglen);
    } finally {
      Module._free(sk);
      Module._free(msg);
      Module._free(sig);
      Module._free(siglenPtr);
    }
  }

  function verify(publicKey, message, signature, level = 512) {
    const s = sizes(level);
    if (publicKey.length !== s.publicKeyBytes || signature.length !== s.signatureBytes) return false;
    const pk = malloc(s.publicKeyBytes);
    const msg = malloc(message.length || 1);
    const sig = malloc(s.signatureBytes);
    try {
      writeBytes(pk, publicKey);
      if (message.length) writeBytes(msg, message);
      writeBytes(sig, signature);
      const rc =
        level === 1024
          ? Module._falcon1024_verify(sig, signature.length, msg, message.length, pk)
          : Module._falcon512_verify(sig, signature.length, msg, message.length, pk);
      return rc === 0;
    } finally {
      Module._free(pk);
      Module._free(msg);
      Module._free(sig);
    }
  }

  function nistKatInit(entropy48) {
    if (!(entropy48 instanceof Uint8Array) || entropy48.length !== 48) {
      throw new Error("nistKatInit needs exactly 48 entropy bytes");
    }
    const p = malloc(48);
    try {
      writeBytes(p, entropy48);
      Module._falcon_wasm_nist_kat_init(p);
    } finally {
      Module._free(p);
    }
  }

  function useSystemRng() {
    Module._falcon_wasm_use_system_rng();
  }

  cached = { ready: Promise.resolve(), keygen, sign, verify, nistKatInit, useSystemRng };
  return cached;
}
