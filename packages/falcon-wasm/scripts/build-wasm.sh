#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if ! command -v emcc >/dev/null 2>&1; then
  if [ -f /workspace/emsdk/emsdk_env.sh ]; then
    # shellcheck disable=SC1091
    source /workspace/emsdk/emsdk_env.sh
  else
    echo "emcc not found; install emsdk and source emsdk_env.sh" >&2
    exit 1
  fi
fi

mkdir -p build/obj512 build/obj1024 build/objcommon dist
COMMON_FLAGS="-O2 -std=c99 -sSUPPORT_LONGJMP=0"
INC512="-Ivendor/falcon-padded-512 -Ivendor/common -Iwasm"
INC1024="-Ivendor/falcon-padded-1024 -Ivendor/common -Iwasm"

for f in codec common fft fpr keygen pqclean rng sign vrfy; do
  emcc $COMMON_FLAGS $INC512 -c "vendor/falcon-padded-512/${f}.c" -o "build/obj512/${f}.o"
done
for f in codec common fft fpr keygen pqclean rng sign vrfy; do
  emcc $COMMON_FLAGS $INC1024 -c "vendor/falcon-padded-1024/${f}.c" -o "build/obj1024/${f}.o"
done
emcc $COMMON_FLAGS -Ivendor/common -c vendor/common/fips202.c -o build/objcommon/fips202.o
emcc $COMMON_FLAGS -Ivendor/common -c vendor/common/aes.c -o build/objcommon/aes.o
emcc $COMMON_FLAGS -Ivendor/common -Iwasm -c wasm/randombytes.c -o build/objcommon/randombytes.o
emcc $COMMON_FLAGS -Iwasm -Ivendor/falcon-padded-512 -Ivendor/falcon-padded-1024 -c wasm/glue.c -o build/objcommon/glue.o

emcc $COMMON_FLAGS \
  build/obj512/*.o build/obj1024/*.o build/objcommon/*.o \
  -o dist/falcon.js \
  -s MODULARIZE=1 \
  -s EXPORT_ES6=1 \
  -s ENVIRONMENT=web,node,worker \
  -s EXPORTED_FUNCTIONS='["_falcon512_keypair","_falcon512_sign","_falcon512_verify","_falcon1024_keypair","_falcon1024_sign","_falcon1024_verify","_falcon_wasm_nist_kat_init","_falcon_wasm_use_system_rng","_falcon_wasm_kat_mode","_malloc","_free"]' \
  -s EXPORTED_RUNTIME_METHODS='["HEAPU8","HEAPU32","getValue","setValue"]' \
  -s INCOMING_MODULE_JS_API=['wasmBinary','locateFile'] \
  -s ALLOW_MEMORY_GROWTH=1 \
  -s INITIAL_MEMORY=33554432 \
  -s STACK_SIZE=8388608 \
  -s FILESYSTEM=0 \
  -s ASSERTIONS=0 \
  --no-entry

echo "Built dist/falcon.js + dist/falcon.wasm ($(wc -c < dist/falcon.wasm) bytes wasm)"

# Re-embed WASM after rebuild
node -e '
const fs=require("fs");
const b=fs.readFileSync("dist/falcon.wasm");
const b64=b.toString("base64");
fs.writeFileSync("src/wasm-binary.js",
  "/** Auto-generated Falcon WASM bytes (base64). */\n" +
  "export const FALCON_WASM_BASE64 = `" + b64 + "`;\n" +
  "export function falconWasmBinary() {\n" +
  "  if (typeof Buffer !== \"undefined\") return Buffer.from(FALCON_WASM_BASE64, \"base64\");\n" +
  "  const bin = atob(FALCON_WASM_BASE64);\n" +
  "  const out = new Uint8Array(bin.length);\n" +
  "  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);\n" +
  "  return out;\n" +
  "}\n"
);
console.log("Re-embedded wasm-binary.js");
'
